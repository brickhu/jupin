import type { DictAudioRefs } from '@jushuo/shared'

import { fetchArticleContent } from '../../lib/content'
import { lookupWord } from '../../lib/api/dict'
import { addVocabWord, fetchVocabStatus, removeVocabWord } from '../../lib/api/client'
import { AUTH_RETRY_HINT, ensureAuthed, isAuthed } from '../../lib/auth'
import { dictAudioSrcOfEntry, markDictWordKnown } from '../../lib/audio/dict-audio'
import { speak } from '../../lib/audio/tts'
import { playAudioUrl, stopVoiceAndWordAudio } from '../../lib/playback'
import {
  displayWordOf,
  highlightWordSegments,
  parseAiDefinition,
  parseSenses,
  type AiBlock,
  type DictSenseRow,
  type DictToken,
} from '../../lib/dict-view'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐ **词典查看组件**（长按/点词打开）—— `half-screen-dialog` 外壳 + 词典排版。
 *
 * · 外壳：抓手 / 遮罩 / 滚动 / 下拉关闭全部交给 `half-screen-dialog`（large + grabber）；
 * · 数据：服务端词典（音标 / 义项 / 变体 / 助记 / 例句 / AI 释义 / 静态发音）；
 * · 底部按钮：未加入「加入生词本」；已加入「从生词本移除」（图 2 的浅色态）。
 *
 * ⚠️ 不再自己调 `overlay-pause`：`half-screen-dialog` 的 show 观察者已经统一登记，
 *    两边都调会把"浮层数"加两次、关的时候恢复不回去。
 * ⚠️ 例句高亮 / AI 释义分块在 `lib/dict-view.ts`（纯函数、有单测），WXML 只负责画。
 */

interface DictExampleView {
  en: string
  zh: string
  tokens: DictToken[]
}

interface DictData {
  headword: string
  phonetic: { us: string; uk: string }
  senses: DictSenseRow[]
  variants: { name: string; value: string }[]
  examples: DictExampleView[]
  mnemonics: string[]
  aiBlocks: AiBlock[]
  audio: DictAudioRefs
  loaded: boolean
}

/** 组件实例上的私有手势状态（不参与渲染，避免 scroll 每帧 setData） */
interface Internals {
  /** 发音播放代次：旧音频的 onEnded 不能把新一次播放的按钮状态清掉 */
  speakSeq: number
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.speakSeq === undefined) p.speakSeq = 0
  return p
}

const EMPTY_DICT: DictData = {
  headword: '',
  phonetic: { us: '', uk: '' },
  senses: [],
  variants: [],
  examples: [],
  mnemonics: [],
  aiBlocks: [],
  audio: { us: null, uk: null },
  loaded: false,
}

Component({
  properties: {
    show: { type: Boolean, value: false },
    articleId: { type: String, value: '' },
    word: { type: String, value: '' },
    index: { type: Number, value: -1 },
  },

  data: {
    /** 词头（有分拍时是 `sea·shell`） */
    copy: COPY.components.wordSheet,
    wordDisplay: '',
    /** 词典没取到 / 查询中的一句话 */
    meaning: COPY.messages.common.querying,
    tip: '',
    dict: EMPTY_DICT,
    /** 正在播 / 选中的口音 */
    accent: 'us' as 'us' | 'uk',
    accentLabel: COPY.messages.common.usVoice,
    /** 词典加载中：覆盖滚动区、居中画 spinner */
    loading: true,
    /** 正在播这个词的发音（按钮变 accent 并闪烁） */
    speaking: false,
    /** 已在生词本里（服务端状态；拿不到按未加入画） */
    added: false,
    /** 词典查到了才可加入（查不到没有释义可复习） */
    addable: false,
    /** 加入 / 移除进行中（防连点） */
    busy: false,
  },

  observers: {
    'show, articleId, word, index'(show: boolean) {
      if (!show) {
        priv(this).speakSeq++
        stopVoiceAndWordAudio()
        this.setData({ speaking: false })
        return
      }
      /** 词典面板打开即停背景用户录音 / 上一轮词音 */
      stopVoiceAndWordAudio()
      void this.load()
    },
  },

  lifetimes: {
    detached() {
      stopVoiceAndWordAudio()
    },
  },

  methods: {
    async load() {
      const word = String(this.data.word || '')
      const articleId = String(this.data.articleId || '')
      const wi = Number(this.data.index)
      if (!word) return

      const p = priv(this)
      p.speakSeq++

      this.setData({
        wordDisplay: word,
        meaning: COPY.messages.common.querying,
        tip: '',
        dict: EMPTY_DICT,
        loading: true,
        speaking: false,
        accent: 'us',
        accentLabel: COPY.messages.common.usVoice,
        added: false,
        addable: false,
        busy: false,
      })

      /** ① 这句正文里的分拍 / 发音提示（拿不到不影响查词典） */
      let syllables: string[] = []
      /** 从生词列表打开时没有句子（articleId 空）：不要去请求 /api/article/ */
      if (articleId) {
        try {
          const detail = await fetchArticleContent(articleId)
          const w = detail.words?.[wi]
          if (w) {
            syllables = Array.isArray(w.syllables) ? w.syllables : []
            this.setData({ tip: w.tip || '' })
          }
        } catch {
          /* 词表拿不到不影响查词典 */
        }
      }
      if (!this.data.show || this.data.word !== word) return

      /** ② 服务端词典（本地缓存 → 服务端 → 有道；发音是静态副本） */
      const { entry, error } = await lookupWord(word)
      if (!this.data.show || this.data.word !== word) return
      if (!entry) {
        this.setData({
          meaning: COPY.messages.common.dictMissingPrefix + (error || COPY.messages.common.unknownReason),
          loading: false,
          addable: false,
        })
        return
      }

      const head = entry.headword || word
      /** 有分拍就显示带点的写法；分拍对不上时词典原形更稳（sea·shells vs seashell） */
      const surface = displayWordOf(word, syllables)
      this.setData({
        meaning: entry.senses[0] ?? '',
        wordDisplay: surface.includes('·') ? surface : displayWordOf(head, syllables),
        dict: {
          headword: head,
          phonetic: { us: entry.usphone, uk: entry.ukphone },
          senses: parseSenses(entry.senses),
          variants: entry.variants,
          examples: entry.sents.map((e) => ({
            en: e.en,
            zh: e.zh,
            tokens: highlightWordSegments(e.en, [word, head]),
          })),
          mnemonics: entry.mnemonics,
          aiBlocks: parseAiDefinition(entry.aiDefinition),
          audio: entry.audio,
          loaded: true,
        },
        loading: false,
        addable: true,
      })

      /** ③ 已加入状态（只在本机已知"已加入"时问，避免未注册用户吃 403） */
      if (isAuthed()) {
        void fetchVocabStatus(word)
          .then((s) => {
            if (this.data.show && this.data.word === word) this.setData({ added: s.added })
          })
          .catch(() => {
            /* 状态拿不到不影响查词；点按钮时会再走一次身份检查 */
          })
      }
    },

    /** 口音选择：美音 / 英音（按钮只播当前选择） */
    onAccent() {
      wx.showActionSheet({
        itemList: [COPY.messages.components.wordSheet.onAccent, COPY.messages.components.wordSheet.onAccent2],
        success: (res) => {
          const p = priv(this)
          p.speakSeq++
          stopVoiceAndWordAudio()
          const accent = res.tapIndex === 1 ? 'uk' : 'us'
          this.setData({ speaking: false, accent, accentLabel: accent === 'uk' ? COPY.messages.components.wordSheet.success : COPY.messages.common.usVoice })
        },
        fail: () => {
          /* 取消选择不做事 */
        },
      })
    },

    /**
     * 播当前口音：静态副本优先，回退有道直连，最后微信 TTS。
     *
     * · 播放中再点一次 = 停止；
     * · 播放期间按钮用 accent + 闪烁（`speaking`），播完/出错/关掉都复位；
     * · `speakSeq` 防止上一次的 onEnded 把新一次播放的按钮状态清掉。
     */
    async onSpeak() {
      const word = String(this.data.word || '')
      if (!word) return
      const p = priv(this)

      if (this.data.speaking) {
        p.speakSeq++
        stopVoiceAndWordAudio()
        this.setData({ speaking: false })
        return
      }

      const seq = ++p.speakSeq
      stopVoiceAndWordAudio()
      this.setData({ speaking: true })
      const done = () => {
        if (p.speakSeq === seq) this.setData({ speaking: false })
      }

      const accent = this.data.accent
      const src = await dictAudioSrcOfEntry(
        word,
        accent === 'uk' ? 2 : 1,
        /** 还没 load 完就点喇叭：不知道有无静态发音 ⇒ 仍走原兜底（entry 视作未知） */
        this.data.dict.loaded ? { audio: this.data.dict.audio } : null,
      )
      if (p.speakSeq !== seq) return
      try {
        if (src) {
          stopVoiceAndWordAudio()
          await playAudioUrl(src, COPY.messages.common.dictVoice, done)
          markDictWordKnown(word)
          return
        }
      } catch {
        /* 静态副本 / 直连都不行 ⇒ TTS */
      }
      if (p.speakSeq !== seq) return
      const file = await speak(word)
      if (p.speakSeq !== seq) return
      if (file) {
        stopVoiceAndWordAudio()
        await playAudioUrl(file, COPY.messages.common.pluginVoice, done).catch(done)
      } else done()
    },

    /**
     * 加入 / 移除生词本（同一个按钮的两种状态）。
     *
     * ⚠️ 未加入 → 先过身份门禁；已加入 → 直接移除（可再点回来，不需要二次确认）。
     * ⚠️ 移除失败要把状态翻回去 —— 本页的真相是服务端那一份。
     */
    async onToggleVocab() {
      const word = String(this.data.word || '')
      if (!word || this.data.loading || !this.data.addable || this.data.busy) return
      const auth = await ensureAuthed()
      if (auth === 'unknown') {
        wx.showToast({ title: AUTH_RETRY_HINT, icon: 'none', duration: 2000 })
        return
      }
      if (auth !== 'joined') return

      const wasAdded = this.data.added
      this.setData({ busy: true })
      try {
        if (wasAdded) {
          await removeVocabWord(word)
          this.setData({ added: false })
          wx.showToast({ title: COPY.messages.components.wordSheet.onToggleVocabTitle, icon: 'none' })
        } else {
          const res = await addVocabWord(word)
          this.setData({ added: true })
          wx.showToast({ title: res.added ? COPY.messages.components.wordSheet.onToggleVocab : COPY.messages.components.wordSheet.onToggleVocab2, icon: 'none' })
        }
      } catch (err) {
        this.setData({ added: wasAdded })
        wx.showToast({
          title: (err as Error).message || (wasAdded ? COPY.messages.components.wordSheet.onToggleVocab3 : COPY.messages.components.wordSheet.onToggleVocab4),
          icon: 'none',
          duration: 2000,
        })
      } finally {
        this.setData({ busy: false })
      }
    },

    onClose() {
      priv(this).speakSeq++
      stopVoiceAndWordAudio()
      this.setData({ speaking: false })
      this.triggerEvent('close')
    },
  },
})
