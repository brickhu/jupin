import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'
import { articleIdOf } from '@jushuo/shared'

import { createPendingStore, type PendingRecord } from './pending-store'

const dirs: string[] = []
async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), 'jupin-pending-'))
  dirs.push(dir)
  return { dir, store: createPendingStore(dir) }
}

afterAll(async () => {
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })))
})

function record(over: Partial<PendingRecord> = {}): PendingRecord {
  const text = over.text ?? 'Hello world.'
  return {
    version: 1,
    id: articleIdOf(text),
    text,
    author: null,
    translation: '你好世界',
    lang: 'en',
    difficulty: 'A1',
    challenge: '短句不难，读顺才有味',
    tips: [],
    tags: ['治愈'],
    instruction: null,
    emphasis: [],
    words: [],
    links: [],
    audios: [
      {
        voice: 'Donna_v3.1',
        accent: 'us',
        file: 'us.mp3',
        durationMs: 1000,
        timing: [{ startMs: 0, endMs: 1000 }],
      },
    ],
    cover: {
      fullFile: 'cover.jpg',
      thumbFile: 'cover.thumb.jpg',
      meta: {
        source: 'pexels',
        width: 1280,
        height: 720,
        color: '#111111',
        alt: '',
        pageUrl: 'https://example.test/photo',
        photographer: { name: 'nobody', url: 'https://example.test/u' },
        license: 'pexels-license',
        query: 'sea',
      },
    },
    createdAt: '2026-12-17T05:00:00.000Z',
    publishes: {},
    ...over,
  }
}

describe('pending-store —— 待发布区只读写本机文件', () => {
  it('save → get → list：一条记录能取回，资产路径安全', async () => {
    const { store, dir } = await freshStore()
    const rec = record()
    await store.save(rec)
    expect(await store.get(rec.id)).toEqual(rec)
    expect((await store.list()).map((r) => r.id)).toEqual([rec.id])
    expect(store.assetPath(rec.id, 'us.mp3')).toBe(join(dir, rec.id, 'us.mp3'))
  })

  it('列表按 createdAt 倒序，忽略损坏 / 非法目录', async () => {
    const { store, dir } = await freshStore()
    const a = record({ text: 'First sentence here.', createdAt: '2026-12-17T01:00:00.000Z' })
    const b = record({ text: 'Second sentence here.', createdAt: '2026-12-17T02:00:00.000Z' })
    await store.save(a)
    await store.save(b)
    await mkdir(join(dir, '0123456789abcdef'), { recursive: true })
    await writeFile(join(dir, '0123456789abcdef', 'record.json'), '{not json')
    await mkdir(join(dir, 'not-an-id'), { recursive: true })
    expect((await store.list()).map((r) => r.id)).toEqual([b.id, a.id])
    expect(await store.get('not-an-id')).toBeNull()
  })

  it('markPublished 只记成功环境，并持久化', async () => {
    const { store } = await freshStore()
    const rec = record()
    await store.save(rec)
    await store.markPublished(rec.id, 'local', '2026-12-17T03:00:00.000Z')
    await store.markPublished(rec.id, 'dev', '2026-12-17T04:00:00.000Z')
    const got = await store.get(rec.id)
    expect(got?.publishes).toEqual({ local: '2026-12-17T03:00:00.000Z', dev: '2026-12-17T04:00:00.000Z' })
    expect(got?.publishes.prod).toBeUndefined()
    expect(JSON.parse(await readFile(store.assetPath(rec.id, 'record.json')!, 'utf8'))).toMatchObject({
      publishes: { local: '2026-12-17T03:00:00.000Z' },
    })
  })

  it('路径穿越 / 非法 id 一律拒绝', async () => {
    const { store } = await freshStore()
    expect(store.assetPath('../x', 'us.mp3')).toBeNull()
    expect(store.assetPath(record().id, '../secret')).toBeNull()
    expect(store.assetPath(record().id, 'sub/us.mp3')).toBeNull()
    await expect(store.save(record({ id: '../x' }))).rejects.toThrow(/不合法/)
    expect(await store.get('../../etc/passwd')).toBeNull()
  })

  it('remove 删一条，不存在返回 false', async () => {
    const { store } = await freshStore()
    const rec = record()
    await store.save(rec)
    expect(await store.remove(rec.id)).toBe(true)
    expect(await store.get(rec.id)).toBeNull()
    expect(await store.remove(rec.id)).toBe(false)
  })
})
