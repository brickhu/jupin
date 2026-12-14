import { beforeEach, describe, expect, it } from 'vitest'

import {
  listQuoteCardFiles,
  markQuoteCardInUse,
  pruneQuoteCardFiles,
  releaseQuoteCardInUse,
  writeQuoteCardFile,
} from './share-card-files'

const DIR = '/u'
const A = '0123456789abcdef'
const B = 'fedcba9876543210'
const C = '0011223344556677'

let files: Map<string, { data: string; size: number; mtime: number }>
let clock = 1_000_000

/** 极简假 fs：只实现 share-card-files 用到的那几个同步方法 */
function installWx(): void {
  files = new Map()
  const fsm = {
    readdirSync: (dir: string) =>
      [...files.keys()]
        .filter((p) => p.startsWith(dir + '/'))
        .map((p) => p.slice(dir.length + 1)),
    statSync: (p: string) => {
      const f = files.get(p)
      if (!f) throw new Error('ENOENT')
      return { size: f.size, lastModifiedTime: Math.floor(f.mtime / 1000) }
    },
    unlinkSync: (p: string) => {
      if (!files.delete(p)) throw new Error('ENOENT')
    },
    writeFileSync: (p: string, data: string) => {
      clock += 1000
      files.set(p, { data, size: data.length, mtime: clock })
    },
  }
  ;(globalThis as unknown as { wx: unknown }).wx = {
    env: { USER_DATA_PATH: DIR },
    getFileSystemManager: () => fsm,
  }
}

beforeEach(() => {
  clock = 1_000_000
  installWx()
})

describe('金句卡本地文件（prd §7.11b 第 8 条）', () => {
  it('⭐ 最多留 2 张：写第三张前删最旧', () => {
    writeQuoteCardFile(A, 'aaa')
    writeQuoteCardFile(B, 'bbb')
    writeQuoteCardFile(C, 'ccc')
    const names = listQuoteCardFiles().map((f) => f.name)
    expect(names).toEqual(['quote-card-' + B + '.jpg', 'quote-card-' + C + '.jpg'])
  })

  it('同一句只留一份（覆盖，不叠加）', () => {
    writeQuoteCardFile(A, 'aaa')
    writeQuoteCardFile(A, 'aaaa')
    const list = listQuoteCardFiles()
    expect(list).toHaveLength(1)
    expect(files.get(list[0]?.path ?? '')?.data).toBe('aaaa')
  })

  it('24 小时前的旧图会被清掉', () => {
    writeQuoteCardFile(A, 'aaa')
    const old = listQuoteCardFiles()[0]?.path ?? ''
    files.get(old)!.mtime = Date.now() - 25 * 60 * 60 * 1000
    pruneQuoteCardFiles()
    expect(listQuoteCardFiles()).toHaveLength(0)
  })

  it('⭐ 正在被分享面板读的文件不删（in-use）', () => {
    writeQuoteCardFile(A, 'aaa')
    const path = listQuoteCardFiles()[0]?.path ?? ''
    markQuoteCardInUse(path)
    files.get(path)!.mtime = Date.now() - 25 * 60 * 60 * 1000
    pruneQuoteCardFiles()
    expect(listQuoteCardFiles()).toHaveLength(1)
    releaseQuoteCardInUse(path)
    pruneQuoteCardFiles()
    expect(listQuoteCardFiles()).toHaveLength(0)
  })

  it('只碰 quote-card-*.jpg（战绩卡文件不归它管）', () => {
    files.set(DIR + '/share-card-latest.jpg', { data: 'x', size: 1, mtime: 1 })
    writeQuoteCardFile(A, 'aaa')
    pruneQuoteCardFiles()
    expect(files.has(DIR + '/share-card-latest.jpg')).toBe(true)
  })

  it('句子 id 不合法 ⇒ 直接拒（挡住路径拼接）', () => {
    expect(() => writeQuoteCardFile('../evil', 'x')).toThrow()
  })
})
