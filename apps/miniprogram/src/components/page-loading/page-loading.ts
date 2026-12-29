/**
 * ⭐ 全站页面级数据加载 —— 页面正中的一颗 spinner。
 *
 * ⚠️ 页面首屏还没有数据可画时只放它：不写「加载中…」文案、不用骨架屏 / 卡片占位。
 *    翻页 / 加载更多仍留在列表底部，不归它管。
 * ⚠️ fixed + pointer-events-none：不受页面滚动 / 列表高度影响，也不会挡住导航或搜索框。
 * ⚠️ 尺寸只在这里定义一次；首页启动遮罩与句屏 loading 也用同一颗 spinner 的同一尺寸，
 *    避免首屏从一种样式切换到另一种样式。
 */
import { COPY } from '../../copy/zh-CN'
Component({
            data: { copy: COPY.components.pageLoading },
          })
