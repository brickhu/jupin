/**
 * wxss-lint.mjs 的类型声明。
 *
 * ⚠️ 为什么需要单独一个 .d.mts：lint 是给 build.mjs（纯 node）用的 .mjs，
 *    而单测是 .ts —— 没有声明文件的话 tsc 报 TS7016（隐式 any 模块），
 *    于是「检查配置的模块」自己过不了类型检查。
 */
export interface WxProblem {
  /** 1 起的行号 */
  line: number
  /** 人话描述（反引号 / 孤立的注释结尾 / 花括号不配平…） */
  what: string
}

export function lintWxSource(text: string): WxProblem[]
/**
 * ⭐ WXML 专有：`<text>` 的内容另起一行会被渲染出一个空行（`<text>` 保留换行）。
 * 与 lintWxSource 分开：那条逐字符扫结构，这条要按行看上下文。
 */
export function lintMultilineText(text: string): WxProblem[]
/**
 * ⭐ 连续两行完全相同（且含 `="`）—— 编辑残留，会变成页面上的**可见文字**。
 * 判据刻意收得很紧（先试"连续重复行"时全仓 54 处命中、全是正常的 `</view>`）。
 */
export function lintDuplicateLine(text: string): WxProblem[]
/**
 * ⭐ WXML 专有：**文本里的裸 `<`** 会让整个 WXML 编译失败
 * （构建只拷贝不编译，所以要在这里拦；开发者工具才会报 unexpected character）。
 * 标签 / 闭合标签 / 注释、以及**属性表达式**里的 `<` 都合法（energy.wxml 的 `<= 0`）。
 */
export function lintWxmlAngleChars(text: string): WxProblem[]
