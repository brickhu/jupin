// @ts-nocheck -- vendor three.js r162 is JS-only; this thin TS entry gives every model one shared copy.
/**
 * 3D 场景（trophy / cookie / flame）共用的一份 Three.js。
 * 每个 src 下的 .ts 都是一个独立小程序模块（build 的 externalStateful 外置本地 import）；
 * 模型直接 import vendor 的 JS 会被各自 inline 一份 Three（两份 ~1 MB），
 * 所以统一从这里 require —— 只构建/存在一份 Three。
 */
export * from './three/three.module.js'
