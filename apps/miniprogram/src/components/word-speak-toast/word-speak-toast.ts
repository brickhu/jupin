/**
 * ⭐ **单词发音提示条**（首页点词听音 / 排行榜点词听音共用）。
 *
 * 只负责展示：`show` / `word` / `playing` 都由宿主的播放状态机喂进来；
 * 加载中显示旋转图标，出声后换成声波图标（不消失），播完由宿主收起。
 *
 * 可选 `score` + `scoreClass`（排行榜用）：单词按 `text-score-*` 分值色上色，
 * 后面的分数数值固定用 page-1 前景色。首页不传这两个 prop。
 */
Component({
  options: { styleIsolation: 'apply-shared' },

  properties: {
    show: { type: Boolean, value: false },
    word: { type: String, value: '' },
    /** true = 已经出声（loading → 声波图标） */
    playing: { type: Boolean, value: false },
    /** 单词后的分数数值（空串 = 不显示；排行榜传入） */
    score: { type: String, value: '' },
    /** 单词的 text-score-* 分值色（'text-score-bad' / low / normal / high） */
    scoreClass: { type: String, value: '' },
  },
})
