/**
 * ⭐ **头像堆栈**（2026-12-18 排行榜「最新参与」入口）—— 最多 `max` 个圆形头像叠放。
 *
 * ⚠️ 头像地址由调用方换好址（`attachAvatarSrc`），组件不认 cloud fileID：
 *    它只负责「一排 32rpx 的头像、后一个压前一个」。
 */
Component({
  options: { styleIsolation: 'apply-shared' },

  properties: {
    /** 可直接进 `<image src>` 的头像地址（空串会被丢掉） */
    avatars: { type: Array, value: [] as string[] },
    /** 最多显示几个（设计稿是 5 个） */
    max: { type: Number, value: 5 },
  },

  data: {
    list: [] as string[],
  },

  observers: {
    'avatars,max'() {
      this.sync()
    },
  },

  lifetimes: {
    /** ⚠️ 观察者不一定为初值触发 —— 挂载后再算一遍 */
    attached() {
      this.sync()
    },
  },

  methods: {
    sync() {
      const raw = Array.isArray(this.data.avatars) ? (this.data.avatars as unknown[]) : []
      const max = Math.max(0, Math.min(10, Number(this.data.max) || 0))
      this.setData({ list: raw.filter((x) => typeof x === 'string' && !!x).slice(0, max) as string[] })
    },
  },
})
