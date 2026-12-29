import type { VocabItem } from '@jushuo/shared'

import { listVocab, removeVocabWord, setVocabMastered } from '../../../lib/api/client'
import { lookupWord } from '../../../lib/api/dict'
import { dictAudioSrcOfEntry, markDictWordKnown } from '../../../lib/audio/dict-audio'
import { speak } from '../../../lib/audio/tts'
import { navPadTop } from '../../../lib/nav'
import { playAudioUrl, stopAudio } from '../../../lib/playback'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 生词列表（用户 2026-12-14 设计稿的 pages/me/words/list）：
 *   · 一行：发音 + 单词 + 未掌握/已掌握 + X（移出）
 *   · 点整行 → 词典查看组件（word-sheet）；发音 / 状态 / 移出各自 catchtap，不触发整行
 *   · 列表只做展示；状态切「已掌握」仍保留（点状态文字），入口不抢整行点击
 */
Page({
  data: {
    copy: COPY.pages.meVocabList,
    navTop: 0,
    loading: true,
    error: '',
    rows: [] as VocabItem[],
    wordSheet: { visible: false, word: '' },
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  onShow() {
    if (!this.data.loading) void this.load()
  },

  async onPullDownRefresh() {
    await this.load()
    wx.stopPullDownRefresh()
  },

  async load() {
    this.setData({ error: '', loading: this.data.rows.length === 0 })
    try {
      const list = await listVocab()
      this.setData({ loading: false, rows: list.items })
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.common.loadFailed })
    }
  },

  onRetry() {
    void this.load()
  },

  /** 点一行：打开词典弹窗（articleId 空 —— 词卡不依赖句子分拍） */
  onOpenWord(e: WechatMiniprogram.TouchEvent) {
    const word = String((e.currentTarget.dataset as { word?: string }).word ?? '')
    if (!word) return
    stopAudio()
    this.setData({ wordSheet: { visible: true, word } })
  },

  onWordSheetClose() {
    this.setData({ 'wordSheet.visible': false })
    void this.load()
  },

  /** 发音（catchtap）：静态副本优先，回退直连 / TTS */
  async onSpeak(e: WechatMiniprogram.TouchEvent) {
    const word = String((e.currentTarget.dataset as { word?: string }).word ?? '')
    if (!word) return
    stopAudio()
    const { entry } = await lookupWord(word)
    const url = await dictAudioSrcOfEntry(word, 1, entry)
    try {
      if (url) {
        await playAudioUrl(url, COPY.messages.common.dictVoice, () => {})
        markDictWordKnown(word)
        return
      }
    } catch {
      /* fall through */
    }
    const src = await speak(word)
    if (src) await playAudioUrl(src, COPY.messages.common.pluginVoice, () => {})
  },

  /** 点状态文字：未掌握 ↔ 已掌握（catchtap，不打开词卡） */
  async onMaster(e: WechatMiniprogram.TouchEvent) {
    const ds = e.currentTarget.dataset as { word?: string; mastered?: number | string }
    const word = String(ds.word ?? '')
    if (!word) return
    const next = Number(ds.mastered) !== 1
    try {
      await setVocabMastered(word, next)
      wx.showToast({ title: next ? COPY.messages.pages.meVocabList.onMaster : COPY.messages.pages.meVocabList.onMaster2, icon: 'none' })
      await this.load()
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.common.operationFailed, icon: 'none', duration: 2000 })
    }
  },

  async onRemove(e: WechatMiniprogram.TouchEvent) {
    const word = String((e.currentTarget.dataset as { word?: string }).word ?? '')
    if (!word) return
    const ok = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: COPY.messages.pages.meVocabList.onRemoveTitle,
        content: COPY.messages.pages.meVocabList.onRemoveContent,
        confirmText: COPY.messages.pages.meVocabList.onRemoveConfirmText,
        confirmColor: '#FF4C4C',
        success: (r) => resolve(Boolean(r.confirm)),
        fail: () => resolve(false),
      })
    })
    if (!ok) return
    try {
      await removeVocabWord(word)
      wx.showToast({ title: COPY.messages.pages.meVocabList.onRemoveTitle2, icon: 'none' })
      await this.load()
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.pages.meVocabList.onRemove, icon: 'none', duration: 2000 })
    }
  },
})
