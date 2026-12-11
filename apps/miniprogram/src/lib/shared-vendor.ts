/**
 * ⭐ `@jushuo/shared` 的唯一出口（构建期 vendor）。
 *
 * ⚠️ 不要在业务代码里 import 这个文件：构建插件已把所有 `@jushuo/shared`
 *    的 import 外置成对 `lib/shared-vendor.js` 的 require，每个模块只留一份。
 * ⚠️ 这里用**相对路径**直连源码（而不是 alias），否则构建插件会把它自己也外置掉。
 */
export * from '../../../../packages/shared/src/index'
