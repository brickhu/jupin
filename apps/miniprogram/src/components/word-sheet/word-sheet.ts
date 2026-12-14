import { fetchArticleContent } from '../../lib/content'
import { lookupWord } from '../../lib/api/dict'
import { addVocabWord, fetchVocabStatus } from '../../lib/api/client'
import { AUTH_RETRY_HINT, ensureAuthed, isAuthed } from '../../lib/auth'
import { dictAudioSrc, markDictWordKnown } from '../../lib/audio/dict-audio'
import { speak } from '../../lib/audio/tts'
import { playAudioUrl, stopAudio } from '../../lib/playback'
import { overlayHidden, overlayShown } from '../../lib/overlay-pause'

/**
 * ⭐ **点词释义词卡**（长按 / 点词都走它）。
 *
 * 数据：服务端词典（音标 / 义项 / 例句 / 变体 / 助记 / AI 释义）+ 这句正文的 ipa/tip。
 * ⚠️ 查词走 `lib/api/dict`（服务端），端上不再直连有道。
 * ⚠️ 「加入生词本」要身份：未加入 → `ensureAuthed()` 会把人送去加入页（与收藏同一道门）。
 */

interface DictData {
  usphone: string
  ukphone: string
  senses: string[]
  sents: { en: string; zh: string }[]
  variants: { name: string; value: string }[]
  mnemonics: string[]
  aiDefinition: string
  headword: string
  audio: { us: { full: string; kind: 'cloud' | 'http' } | null; uk: { full: string; kind: 'cloud' | 'http' } | null }
  loaded: boolean
}

const EMPTY_DICT: DictData = {
  usphone: '',
  ukphone: '',
  senses: [],
  sents: [],
  variants: [],
  mnemonics: [],
  aiDefinition: '',
  headword: '',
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
    counted: false,
    ipa: '',
    meaning: '查询中…',
    tip: '',
    dict: EMPTY_DICT,
    /** 已在生词本里（服务端状态；拿不到就按"未加入"画） */
    added: false,
    /** 能不能加入 —— 只有词典查到了才可加（查不到没有释义可复习） */
    addable: false,
    adding: false,
  },
  observers: {
    'show, articleId, word, index'(show: boolean) {
      if (!show) {
        this.data.counted && overlayHidden()
        this.data.counted = false
        return
      }
      if (!this.data.counted) {
        this.data.counted = true
        overlayShown()
      }
      void this.load()
    },
  },
  lifetimes: {
    detached() {
      if (this.data.counted) overlayHidden()
      this.data.counted = false
      stopAudio()
    },
  },
  methods: {
    async load() {
      const clean = this.data.word
      const articleId = this.data.articleId
      const wi = Number(this.data.index)
      if (!clean) return
      this.setData({
        ipa: '',
        meaning: '查询中…',
        tip: '',
        dict: EMPTY_DICT,
        added: false,
        addable: false,
        adding: false,
      })
      let ipa = ''
      let tip = ''
      try {
        const detail = await fetchArticleContent(articleId)
        const w = detail.words?.[wi]
        if (w) {
          ipa = w.ipa || ''
          tip = w.tip || ''
        }
      } catch {
        /* 词表拿不到不影响查词典 */
      }
      if (!this.data.show || this.data.word !== clean) return
      this.setData({ ipa, tip })

      /**
       * ⚠️ 只在本机已知"已加入"时问状态：未加入时问会吃 403，
       *    而那是**被动检查**，不该触发"清身份"那条全局处理。
       */
      if (isAuthed()) {
        void fetchVocabStatus(clean)
          .then((s) => {
            if (this.data.show && this.data.word === clean) this.setData({ added: s.added })
          })
          .catch(() => {
            /* 状态拿不到不影响查词；点按钮时会再走一次身份检查 */
          })
      }

      const { entry, error } = await lookupWord(clean)
      if (!this.data.show || this.data.word !== clean) return
      if (!entry) {
        this.setData({ meaning: '词典没取到：' + (error || '未知原因') })
        return
      }
      this.setData({
        meaning: entry.senses[0] ?? '',
        addable: true,
        ipa: this.data.ipa || (entry.usphone ? '/' + entry.usphone + '/' : ''),
        dict: {
          usphone: entry.usphone,
          ukphone: entry.ukphone,
          senses: entry.senses,
          sents: entry.sents,
          variants: entry.variants,
          mnemonics: entry.mnemonics,
          aiDefinition: entry.aiDefinition,
          headword: entry.headword,
          audio: entry.audio,
          loaded: true,
        },
      })
    },

    /** ⭐ 加入生词本（未加入先去加入页；已加入则该按钮不可点） */
    async onAdd() {
      const word = String(this.data.word || '')
      if (!word || !this.data.addable || this.data.added || this.data.adding) return
      const auth = await ensureAuthed()
      if (auth === 'unknown') {
        wx.showToast({ title: AUTH_RETRY_HINT, icon: 'none', duration: 2000 })
        return
      }
      if (auth !== 'joined') return
      this.setData({ adding: true })
      try {
        const res = await addVocabWord(word)
        this.setData({ added: true })
        wx.showToast({ title: res.added ? '已加入生词本' : '已在生词本里', icon: 'none' })
      } catch (err) {
        wx.showToast({
          title: (err as Error).message || '加入失败，再试一次',
          icon: 'none',
          duration: 2000,
        })
      } finally {
        this.setData({ adding: false })
      }
    },

    onClose() {
      this.triggerEvent('close')
    },

    async onSpeak() {
      const word = String(this.data.word || '')
      if (!word) return
      stopAudio()
      /** ⭐ 优先我们自己的静态副本，其次有道直连 */
      const url = await dictAudioSrc(word, 1, this.data.dict.audio?.us)
      try {
        if (url) {
          await playAudioUrl(url, '词典发音', () => {})
          markDictWordKnown(word)
          return
        }
      } catch {
        /* fall through */
      }
      const src = await speak(word)
      if (src) await playAudioUrl(src, '插件发音', () => {})
    },
  },
})
