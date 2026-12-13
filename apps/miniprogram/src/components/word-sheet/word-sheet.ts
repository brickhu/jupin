import { fetchArticleContent } from '../../lib/content'
import { lookupWord } from '../../lib/api/dict'
import { dictAudioUrl, markDictWordKnown } from '../../lib/audio/dict-audio'
import { speak } from '../../lib/audio/tts'
import { playAudioUrl, stopAudio } from '../../lib/playback'
import { overlayHidden, overlayShown } from '../../lib/overlay-pause'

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
    dict: { usphone: '', ukphone: '', senses: [] as string[], sents: [] as { en: string; zh: string }[], loaded: false },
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
        dict: { usphone: '', ukphone: '', senses: [], sents: [], loaded: false },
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
      void lookupWord(clean).then(({ entry, error }) => {
        if (!this.data.show || this.data.word !== clean) return
        if (!entry) {
          this.setData({ meaning: '词典没取到：' + (error || '未知原因') })
          return
        }
        this.setData({
          meaning: entry.senses[0] ?? '',
          ipa: this.data.ipa || (entry.usphone ? '/' + entry.usphone + '/' : ''),
          dict: {
            usphone: entry.usphone,
            ukphone: entry.ukphone,
            senses: entry.senses,
            sents: entry.sents,
            loaded: true,
          },
        })
      })
    },

    onClose() {
      this.triggerEvent('close')
    },

    async onSpeak() {
      const word = String(this.data.word || '')
      if (!word) return
      stopAudio()
      const url = dictAudioUrl(word, 1)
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
