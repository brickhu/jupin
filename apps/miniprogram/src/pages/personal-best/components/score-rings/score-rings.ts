import { ringDataUri } from '../../../../lib/ring'
import { scoreClassOf } from '../../../../lib/score-colors'

/**
 * ⭐⭐ **分数环卡**（设计稿 `1. pages/index/confirm` / `2.pages/personal-best/index`）。
 *
 * 一张卡 = 总分 + 标准 · 精确 · 流利 三个环；右侧箭头展开「这一把的提交信息」。
 * 三个地方用它：confirm 态（这一把）、最佳战绩页的逐次卡（每一把）。
 *
 * ## 为什么另做一个组件（不改 `score-card`）
 *
 * `score-card` 是**进度条**版，句库列表 / 「我的挑战」在用它（一列四行条）。
 * 这次稿子要的是**分项环 + 分数并排**，两种形状摆在同一张卡上没法兼顾；
 * 硬改老组件会让那些页面的排版一起变。⇒ 新的一个，老的不动。
 *
 * ## 环怎么画
 *
 * 用 `lib/ring.ts` 的 **SVG data URI**（真机不渲染 conic-gradient，见那里的说明），
 * 外面叠一层 `<text>` 放环里的标签。
 * ⚠️ 环的颜色是**设计稿的固定色**（与 `score-card` 的固定 #21b99b / #ef9a3a 同一套做法）：
 *    data URI 里的颜色**不认 CSS 变量**（<image> 里的 SVG 是独立文档），只能给具体色值。
 *
 * ## 展开（先占位）
 *
 * `rows` 为空 ⇒ 不画箭头、也不可点（没有东西可展开）。
 * 展开只显示调用方算好的 label / value 行（提交时间 / 引擎 / 第几次 / 时长），
 * 以后加字段只改 rows，不动这里的结构。
 */
const RING_COLOR = '#FCC139'
const RING_TRACK = '#EEEEEE'
/** 设计稿 40px 环、5px 宽 ⇒ 12.5%；`lib/ring.ts` 的缺省是能量环那档（8.5%） */
const RING_STROKE_RATIO = 0.125
const RING_BOX = 72

interface DimView {
  label: string
  pct: number
}

Component({
  options: { styleIsolation: 'apply-shared' },

  properties: {
    /** 总分，**已格式化**（'98.7'；'—' = 没有） */
    score: { type: String, value: '' },
    /** 分项：`[{ label, pct }]`（pct 0–100；缺项由调用方补 0） */
    dims: { type: Array, value: [] },
    /** 展开后的提交信息行：`[{ label, value }]`（空 = 不可展开） */
    rows: { type: Array, value: [] },
  },

  data: {
    /** 整数部分（'98' / '—'） */
    int: '',
    /** 小数部分（'.7'；没有就是空串） */
    dec: '',
    /** 分项环的 data URI（与 dims 同序） */
    rings: [] as string[],
    /** 总分按 score 四档取色（text-score-bad/low/normal/high；空 = 继承） */
    scoreCls: '',
    /** 提交信息是否展开（组件自管；父级不关心） */
    open: false,
  },

  observers: {
    'score,dims'() {
      this.refresh()
    },
  },

  lifetimes: {
    /**
     * ⚠️ 观察者**不一定为初值触发**（与 player 的 boot 同一条坑）：
     *    挂载后再算一遍，免得"属性明明喂了、环却是空的"。
     */
    attached() {
      this.refresh()
    },
  },

  methods: {
    /** 分数拆整数 / 小数 + 分项环的 data URI（唯一实现） */
    refresh() {
      const dims = (this.data.dims || []) as DimView[]
      const raw = String(this.data.score || '')
      const dot = raw.indexOf('.')
      const int = dot < 0 ? raw : raw.slice(0, dot)
      const dec = dot < 0 ? '' : raw.slice(dot)
      this.setData({
        int,
        dec,
        scoreCls: scoreClassOf(raw),
        rings: dims.map((d) => ringDataUri(Number(d?.pct) || 0, RING_COLOR, RING_BOX, RING_TRACK, RING_STROKE_RATIO)),
      })
    },

    /** 点整张卡展开 / 收起（没有 rows 就什么都不做） */
    onToggle() {
      if (!(this.data.rows || []).length) return
      this.setData({ open: !this.data.open })
    },
  },
})
