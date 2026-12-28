/**
 * ⭐ 战绩分卡 —— 出分态（checked）与「最佳成绩详情」面板**共用这一份**。
 *
 * ⚠️ 为什么必须共用：两张卡原来是两套实现（`.jp-card` / `.rc-card`），
 *    字号、间距、条的宽度很快就不一致 —— 同一个分数在两个入口长得不一样，
 *    用户会以为是两回事。这里只保留"分数 + 四维条"这一块，
 *    头部（时长/名次）、句子、按钮仍由各自的宿主负责。
 */
import { scoreClassOf } from '../../../../lib/score-colors'

Component({
  options: { virtualHost: true },
  properties: {
    /** 分数（字符串或数字皆可，如 '81.0' / 76.4） */
    score: { type: String, value: '—' },
    /** 维度：{ label, pct }[]（pct = 0–100） */
    dims: { type: Array, value: [] },
    /**
     * ⭐ bare：去掉自带的背景与内边距（只给「已放在有底色/内边距的卡片里」的场景用，
     *    目前只有「读过的句子」列表卡片；别处仍用默认那块灰卡）。
     */
    bare: { type: Boolean, value: false },
  },
  data: {
    scoreInt: '—',
    scoreDec: '',
    /** 总分按 score 四档取色（text-score-bad/low/normal/high；空 = 继承） */
    scoreCls: '',
  },
  observers: {
    score(v: string) {
      const text = String(v ?? '').trim()
      const m = /^(-?\d+)(\.\d+)?$/.exec(text)
      this.setData({
        scoreInt: m ? m[1] : text || '—',
        scoreDec: m && m[2] ? m[2] : '',
        scoreCls: scoreClassOf(text),
      })
    },
  },
})
