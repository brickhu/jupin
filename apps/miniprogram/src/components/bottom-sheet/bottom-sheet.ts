/**
 * 底部抽屉：Skyline 实现。
 * 只做转发：不接收/更新 Skyline 子组件的 props，避免 worklet 冻结组件实例。
 */
Component({
  properties: {
    visible: { type: Boolean, value: false },
    height: { type: String, value: '' },
    contentRevision: { type: Number, value: 0 },
    closable: { type: Boolean, value: true },
  },
  observers: {
    'visible, height, contentRevision, closable'() {
      this.forward()
    },
  },
  lifetimes: {
    attached() {
      this.forward()
    },
    ready() {
      this.forward()
    },
  },
  methods: {
    forward(retry = 12) {
      const sheet = this.selectComponent('#bsSkyline') as unknown as
        | { configure: (o: { height: string; closable: boolean }) => void; setOpen: (v: boolean) => void }
        | null
      if (!sheet) {
        if (retry > 0) setTimeout(() => this.forward(retry - 1), 30)
        return
      }
      sheet.configure({ height: this.data.height, closable: this.data.closable })
      sheet.setOpen(this.data.visible)
    },
    onChildClose() {
      this.triggerEvent('close')
    },
  },
})
