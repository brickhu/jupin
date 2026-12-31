/**
 * ⭐ 《录音采集协议》独立公开页（PRD §7.16）。
 *
 * 加入页和首次录音授权半屏都打开这一页。本文案不是散落在模板里的营销段落：
 * 版本号来自 `lib/voice-consent.ts`，和本地同意记录共用一份；改协议正文时
 * 同步改版本号，旧同意自然失效，下一次录音会重新询问。
 */
import { navPadTop } from '../../lib/nav'
import { COPY } from '../../copy/zh-CN'
import { VOICE_CONSENT_DATE } from '../../lib/voice-consent'

const LEGAL = COPY.pages.legalVoice

const SECTIONS = [
  { title: LEGAL.s1Title, body: LEGAL.s1Body },
  { title: LEGAL.s2Title, body: LEGAL.s2Body },
  { title: LEGAL.s3Title, body: LEGAL.s3Body },
  { title: LEGAL.s4Title, body: LEGAL.s4Body },
  { title: LEGAL.s5Title, body: LEGAL.s5Body },
  { title: LEGAL.s6Title, body: LEGAL.s6Body },
  { title: LEGAL.s7Title, body: LEGAL.s7Body },
  { title: LEGAL.s8Title, body: LEGAL.s8Body },
  { title: LEGAL.s9Title, body: LEGAL.s9Body },
]

Page({
  data: {
    copy: COPY.pages.legalVoice,
    navTop: 0,
    version: VOICE_CONSENT_DATE,
    sections: SECTIONS,
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
  },
})
