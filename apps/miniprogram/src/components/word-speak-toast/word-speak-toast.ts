/**
 * ⭐ **单词发音提示条**（首页点词听音 / 排行榜点词听音共用）。
 *
 * 只负责展示：`show` / `word` / `playing` 都由宿主的播放状态机喂进来；
 * 加载中显示旋转图标，出声后换成声波图标（不消失），播完由宿主收起。
 *
 * 可选 `score` + `tone`（排行榜用）：底色用该词分数的 score 色（90% 透明），
 * 文字统一 page-1（单词不按音素 / 整词分数改文字色）。首页不传这两个 prop。
 */
import { COPY } from '../../copy/zh-CN'
Component({
  data: { copy: COPY.components.wordSpeakToast },
  options: { styleIsolation: 'apply-shared' },

  properties: {
    show: { type: Boolean, value: false },
    word: { type: String, value: '' },
    /** true = 已经出声（loading → 声波图标） */
    playing: { type: Boolean, value: false },
    /** 单词后的分数数值（空串 = 不显示；排行榜传入） */
    score: { type: String, value: '' },
    /** 整条提示条的分数色档位（bad / low / normal / high）；空 = 默认 page-on/80 */
    tone: { type: String, value: '' },
  },
})
