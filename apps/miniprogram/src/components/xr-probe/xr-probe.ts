/** 官方 XR-FRAME cookie 小样：椭球主体 + 20 颗内置球体巧克力豆（内置 sphere 半径为 1）。 */
const CHIPS = [
  { x: 198.4, y: -68.3, rx: 33.7, ry: 31.8 },
  { x: 99.2, y: 71.1, rx: 53.8, ry: 51.9 },
  { x: -228.8, y: -18.7, rx: 36.5, ry: 37.0 },
  { x: 20.1, y: -198.4, rx: 36.5, ry: 36.0 },
  { x: -126.3, y: 25.3, rx: 34.2, ry: 32.3 },
  { x: -146.9, y: -109.9, rx: 28.5, ry: 35.6 },
  { x: 50.1, y: -61.8, rx: 30.9, ry: 29.5 },
  { x: 177.3, y: 142.2, rx: 31.8, ry: 32.3 },
  { x: 35.6, y: 212.9, rx: 36.0, ry: 29.0 },
  { x: -130.5, y: 201.6, rx: 31.8, ry: 29.0 },
]
const COOKIE_R = 278
const BODY_Z = 0.22

Component({
  properties: {
    /** XR-FRAME 需要内部渲染缓冲区的像素宽高（不是 CSS 宽高） */
    width: { type: Number, value: 0 },
    height: { type: Number, value: 0 },
  },
  data: { ready: false },
  methods: {
    onReady(e: WechatMiniprogram.CustomEvent) {
      console.log('[xr-probe] ready', e?.detail)
      /** 按官方 xr-basic-shadow 例子动态挂 20 颗：addChild 后显式写 Transform，避免 options 里的 position/scale 不生效 */
      const scene: any = (e as any)?.detail?.value
      const xr: any = (wx as any).getXrFrameSystem?.()
      const root: any = scene?.getElementById('chipsRoot')
      if (xr && root) {
        for (const side of [1, -1]) {
          for (const chip of CHIPS) {
            const nx = (chip.x / COOKIE_R) * side
            const ny = (chip.y / COOKIE_R) * side
            const nz = side * BODY_Z * Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))
            const el = scene.createElement(xr.XRMesh, {
              geometry: 'sphere',
              uniforms: 'u_baseColorFactor:0.33 0.22 0.14 1',
            })
            root.addChild(el)
            const transform = el.getComponent(xr.Transform)
            transform.position.setArray([nx, ny, nz])
            transform.scale.setArray([chip.rx / COOKIE_R, chip.ry / COOKIE_R, chip.rx / COOKIE_R])
          }
        }
      } else {
        console.warn('[xr-probe] XR-FRAME runtime/chipsRoot 不可用')
      }
      this.setData({ ready: true })
    },
  },
})
