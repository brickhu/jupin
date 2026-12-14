import type { DictAudioRefs } from '@jushuo/shared'

import { fetchArticleContent } from '../../lib/content'
import { lookupWord } from '../../lib/api/dict'
import { addVocabWord, fetchVocabStatus, removeVocabWord } from '../../lib/api/client'
import { AUTH_RETRY_HINT, ensureAuthed, isAuthed } from '../../lib/auth'
import { dictAudioSrc, markDictWordKnown } from '../../lib/audio/dict-audio'
import { speak } from '../../lib/audio/tts'
import { playAudioUrl, stopAudio } from '../../lib/playback'
import { sheetDragOf } from '../../lib/sheet-drag'
import {
  displayWordOf,
  highlightWordSegments,
  parseAiDefinition,
  parseSenses,
  type AiBlock,
  type DictSenseRow,
  type DictToken,
} from '../../lib/dict-view'

/**
 * ⭐ **词典查看组件**（长按/点词打开）—— `bottom-sheet` 外壳 + 词典排版。
 *
 * · 外壳：抓手 / 遮罩 / 下拉关闭全部交给 `bottom-sheet`（`drag-from-grab` 让内容可滚）；
 * · 数据：服务端词典（音标 / 义项 / 变体 / 助记 / 例句 / AI 释义 / 静态发音）；
 * · 底部按钮：未加入「加入生词本」；已加入「从生词本移除」（图 2 的浅色态）。
 *
 * ⚠️ 不再自己调 `overlay-pause`：`bottom-sheet` 的 show 观察者已经统一登记，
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
  sheetScrollTop: number
  touchStartY: number
  atTopAtStart: boolean
  /** 这次手势里内容是否真的滚过（用于避免「滚到顶再拉」时面板跳一段） */
  scrollMoved: boolean
  touchActive: boolean
  panelDragging: boolean
  /** 发音播放代次：旧音频的 onEnded 不能把新一次播放的按钮状态清掉 */
  speakSeq: number
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.sheetScrollTop === undefined) p.sheetScrollTop = 0
  if (p.touchStartY === undefined) p.touchStartY = 0
  if (p.atTopAtStart === undefined) p.atTopAtStart = true
  if (p.scrollMoved === undefined) p.scrollMoved = false
  if (p.touchActive === undefined) p.touchActive = false
  if (p.panelDragging === undefined) p.panelDragging = false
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
    wordDisplay: '',
    /** 词典没取到 / 查询中的一句话 */
    meaning: '查询中…',
    tip: '',
    dict: EMPTY_DICT,
    /** 正在播 / 选中的口音 */
    accent: 'us' as 'us' | 'uk',
    accentLabel: '美',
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
        stopAudio()
        this.setData({ speaking: false })
        return
      }
      void this.load()
    },
  },

  lifetimes: {
    detached() {
      stopAudio()
    },
  },

  methods: {
    /** 记录滚动位置；只有 scrollTop<=0 时下拉才交还给整面板拖动 */
    onSheetScroll(e: WechatMiniprogram.CustomEvent<{ scrollTop: number }>) {
      const p = priv(this)
      const next = Number(e.detail?.scrollTop ?? 0)
      /** 手势中内容真的滚过（不是 0 附近的抖动）⇒ 之后到顶再拉，不能按最初的手指点算偏移 */
      if (p.touchActive && Math.abs(next - p.sheetScrollTop) > 1) p.scrollMoved = true
      p.sheetScrollTop = next
    },

    onSheetTouchStart(e: WechatMiniprogram.TouchEvent) {
      const touch = e.touches && e.touches[0]
      if (!touch) return
      const p = priv(this)
      p.touchStartY = touch.clientY
      p.atTopAtStart = p.sheetScrollTop <= 0
      p.scrollMoved = false
      p.touchActive = true
      p.panelDragging = false
    },

    /**
     * ⭐ 滚动区在顶部继续下拉 ⇒ 把手势从 scroll-view 交给 bottom-sheet，
     *    整个面板跟着手指往下走（与抓手拖动完全同一条 dragStart/Move/End）。
     *
     * ⚠️ 只有「已经在顶部 + 向下拉」才接管；向上滑 / 中间滚动仍然滚内容。
     * ⚠️ 从中间滚到顶再继续下拉时，用当前手指位置作为起点，避免面板突然跳一大段。
     */
    onSheetTouchMove(e: WechatMiniprogram.TouchEvent) {
      const touch = e.touches && e.touches[0]
      if (!touch) return
      const p = priv(this)
      const sheet = sheetDragOf('dict')
      if (!sheet) return

      if (!p.panelDragging) {
        const dy = touch.clientY - p.touchStartY
        if (p.sheetScrollTop > 0 || dy <= 4) return
        p.panelDragging = true
        sheet.beginDrag(p.atTopAtStart && !p.scrollMoved ? p.touchStartY : touch.clientY)
        sheet.dragMove(touch.clientY)
        return
      }
      sheet.dragMove(touch.clientY)
    },

    onSheetTouchEnd() {
      const p = priv(this)
      p.touchActive = false
      if (!p.panelDragging) return
      p.panelDragging = false
      sheetDragOf('dict')?.dragEnd()
    },

    async load() {
      const word = String(this.data.word || '')
      const articleId = String(this.data.articleId || '')
      const wi = Number(this.data.index)
      if (!word) return

      const p = priv(this)
      p.sheetScrollTop = 0
      p.touchStartY = 0
      p.atTopAtStart = true
      p.scrollMoved = false
      p.touchActive = false
      p.panelDragging = false
      p.speakSeq++

      this.setData({
        wordDisplay: word,
        meaning: '查询中…',
        tip: '',
        dict: EMPTY_DICT,
        loading: true,
        speaking: false,
        accent: 'us',
        accentLabel: '美',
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
          meaning: '词典没取到：' + (error || '未知原因'),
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
        itemList: ['美音', '英音'],
        success: (res) => {
          const p = priv(this)
          p.speakSeq++
          stopAudio()
          const accent = res.tapIndex === 1 ? 'uk' : 'us'
          this.setData({ speaking: false, accent, accentLabel: accent === 'uk' ? '英' : '美' })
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
        stopAudio()
        this.setData({ speaking: false })
        return
      }

      const seq = ++p.speakSeq
      stopAudio()
      this.setData({ speaking: true })
      const done = () => {
        if (p.speakSeq === seq) this.setData({ speaking: false })
      }

      const accent = this.data.accent
      const src = await dictAudioSrc(
        word,
        accent === 'uk' ? 2 : 1,
        this.data.dict.audio?.[accent],
      )
      if (p.speakSeq !== seq) return
      try {
        if (src) {
          await playAudioUrl(src, '词典发音', done)
          markDictWordKnown(word)
          return
        }
      } catch {
        /* 静态副本 / 直连都不行 ⇒ TTS */
      }
      if (p.speakSeq !== seq) return
      const file = await speak(word)
      if (p.speakSeq !== seq) return
      if (file) await playAudioUrl(file, '插件发音', done).catch(done)
      else done()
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
          wx.showToast({ title: '已从生词本移除', icon: 'none' })
        } else {
          const res = await addVocabWord(word)
          this.setData({ added: true })
          wx.showToast({ title: res.added ? '已加入生词本' : '已在生词本里', icon: 'none' })
        }
      } catch (err) {
        this.setData({ added: wasAdded })
        wx.showToast({
          title: (err as Error).message || (wasAdded ? '移除失败，再试一次' : '加入失败，再试一次'),
          icon: 'none',
          duration: 2000,
        })
      } finally {
        this.setData({ busy: false })
      }
    },

    onClose() {
      priv(this).speakSeq++
      stopAudio()
      this.setData({ speaking: false })
      this.triggerEvent('close')
    },
  },
})
