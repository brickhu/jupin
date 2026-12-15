// @ts-nocheck
import { AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, DodecahedronGeometry, DirectionalLight, Group, Mesh, MeshStandardMaterial, OrthographicCamera, Points, PointsMaterial, Scene, AdditiveBlending, SRGBColorSpace, Vector3, WebGLRenderer } from './three-bundle'

export function createFlameBonfire(canvas, gl, width, height, dpr) {
  const renderer = new WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(dpr); renderer.setSize(width, height, false); renderer.outputColorSpace = SRGBColorSpace
  const scene = new Scene(); scene.background = null
  const camera = new OrthographicCamera(-width / 2, width / 2, width / 2, -width / 2, 1, 2000); camera.position.set(0, 0, 1000); camera.lookAt(0, 0, 0)
  scene.add(new AmbientLight(0xffffff, 1.6))
  const key = new DirectionalLight(0xfff0dd, 2.6); key.position.set(-150, 260, 400); scene.add(key)
  const fill = new DirectionalLight(0xbfd8ff, 1.0); fill.position.set(200, 60, 300); scene.add(fill)
  const root = new Group(); scene.add(root)
  const logMat = new MeshStandardMaterial({ color: 0x5c3424, roughness: .78, metalness: 0 }); const logMat2 = new MeshStandardMaterial({ color: 0x7a4a30, roughness: .7, metalness: 0 })
  const up = new Vector3(0, 1, 0)
  const outer = [92, 132, 98, 146, 108], inner = [12, 24, 16, 22, 14], inY = [40, 68, 48, 82, 58]
  for (let k = 0; k < 5; k++) {
    const a = k * Math.PI * 2 / 5 + .28
    const o = new Vector3(Math.cos(a) * outer[k], -112, Math.sin(a) * outer[k] * .45)
    const p = new Vector3(Math.cos(a + .18) * inner[k], inY[k], Math.sin(a + .18) * inner[k] * .45)
    const dir = p.clone().sub(o), len = dir.length()
    const mesh = new Mesh(new CylinderGeometry(8.2, 8.2, len, 7), k % 2 ? logMat : logMat2)
    mesh.quaternion.setFromUnitVectors(up, dir.normalize()); mesh.position.copy(o).add(p).multiplyScalar(.5); root.add(mesh)
  }
  const stoneMat = new MeshStandardMaterial({ color: 0xe9d9ad, roughness: .95, metalness: 0 })
  const rockGeo = new DodecahedronGeometry(1, 0)
  for (let k = 0; k < 9; k++) {
    const a = k * Math.PI * 2 / 9 + .2
    const rock = new Mesh(rockGeo, stoneMat)
    rock.position.set(Math.cos(a) * 80, -88 + ((k % 2) ? 2 : -2), Math.sin(a) * 80 * .42)
    rock.scale.set(22 + (k % 3) * 3, 16 + (k % 2) * 3, 20 + (k % 3) * 2); rock.rotation.set(.3 * k, .6 * k, .2 * k); root.add(rock)
  }
  const N = 120, pos = new Float32Array(N * 3), seeds = []
  for (let i = 0; i < N; i++) { seeds.push({ x: (Math.random() - .5) * 55, z: (Math.random() - .5) * 28, t: Math.random(), s: .3 + Math.random() * .7 }) }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(pos, 3))
  const c2 = wx.createOffscreenCanvas({ type: '2d', width: 64, height: 64 }); const ctx = c2.getContext('2d'); const gr = ctx.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,240,150,1)'); gr.addColorStop(.35, 'rgba(255,170,45,.9)'); gr.addColorStop(1, 'rgba(255,80,0,0)'); ctx.fillStyle = gr; ctx.fillRect(0, 0, 64, 64)
  const tex = new CanvasTexture(c2); tex.colorSpace = SRGBColorSpace
  const pts = new Points(g, new PointsMaterial({ map: tex, size: 20, transparent: true, depthWrite: false, blending: AdditiveBlending, sizeAttenuation: false })); pts.position.y = 20; root.add(pts)
  let t0 = 0
  function renderAt(t) { const tt = t || 0; for (let i = 0; i < N; i++) { const s = seeds[i]; const f = (tt * .55 + s.t) % 1; pos[i*3] = s.x * (1 - f * .35) + Math.sin(tt * 3 + i) * 3 * f; pos[i*3+1] = -25 + f * (150 + s.s * 22); pos[i*3+2] = s.z; } g.attributes.position.needsUpdate = true; root.rotation.y = tt * 1.05; renderer.render(scene, camera) }
  return { renderAt, dispose() { try { renderer.dispose() } catch (e) {} } }
}
