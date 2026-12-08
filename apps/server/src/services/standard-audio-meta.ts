import { readStaticFile, staticFileStamp } from './content'
import { getStorage } from '../storage'
import { mp3DurationMs } from './mp3-duration'
import { audioKeyOf, audioRefOf, type AudioAccent } from './standard-audio'

/**
 * ⭐ 标准音的**时长** —— 卡片上要显示「这一段多长」。
 *
 * ⚠️⚠️ 为什么是现算而不是落库：
 *    · 时长是**内容的属性**，和 MP3 文件绑在一起；库里存一份就是第二份真相
 *      （音频换了、库忘改，卡片上的时长就开始骗人）
 *    · 运行容器里没有 ffprobe，所以只能自己解析（见 mp3-duration.ts）
 *    · 音频文件本身就在镜像里（Dockerfile COPY content），读得到
 *
 * ⚠️ 进程内缓存：一篇只解析一次。首页一次要 7 张卡片、而池子里通常只有几句，
 *    所以命中率很高；解析一个 20–50KB 的文件也就几十微秒。
 * ⚠️⚠️ 缓存**必须带上文件的版本戳**（size+mtime）：音频被重新生成之后
 *    （跑一次流水线 ④）只按路径缓存会一直报旧时长，而且不报错。
 * ⚠️ 解析不出来（文件缺失 / 编码不认）就返回 null，
 *    客户端据此**只显示按钮、不显示时长** —— 而不是显示一个 0:00。
 */
const cache = new Map<string, { stamp: string | null; ms: number | null }>()

/**
 * ⚠️ **每个 id 只告警一次**（进程内）—— 首页一次要 7 张卡片，
 *    不节流的话日志会被同一个 id 刷满，反而看不出是哪几个句子出了问题。
 */
const warned = new Set<string>()

function warnMissing(articleId: string, why: string): void {
  if (warned.has(articleId)) return
  warned.add(articleId)
  console.warn(
    '[audio] ⚠️ 句子 #' + articleId + ' 的标准音算不出时长：' + why +
      '\n          ⇒ 卡片上会**没有时长**。若是被误删，先确认它是不是"只在库里、没有 JSON"的句子' +
      '（见 tools/pipeline 的 findOrphanAudio 注释）。',
  )
}

/**
 * ⭐ **从对象存储取标准音**（⭐ `content/` 移出仓库之后的唯一来源 ✓）
 *
 * ⚠️⚠️ 为什么必须有这条回退：标准音本来就在 COS 里（⭐ admin 上传时写的 ✓），
 *    而 `readStaticFile` 读的是 **content/audio/** ✗ —— 那个目录 2026-10 已从 git 移除 ✓
 *    ⇒ ⚠️ 没有这条回退时 `standardAudioMs` 永远返回 null ✗
 *    ⇒ ⭐ **客户端的「读完自动结束」就永远不触发** ✗✓（用户 2026-10-09 报的就是这个 ✓）
 * ⚠️ 一次下载 ~30-80KB ✓ 之后走内存缓存 ✓（⭐ 只读一次 ✓）
 */
async function readFromStorage(key: string): Promise<Buffer | null> {
  try {
    const bytes = await getStorage().get(key)
    return bytes ? Buffer.from(bytes) : null
  } catch (err) {
    console.warn('[audio] 从对象存储取标准音失败（' + key + '）：' + (err as Error).message)
    return null
  }
}

/**
 * ⭐ **这一段标准音的字节** —— 盘上（本机联调）或对象存储（云端），**两处只取一次**。
 *
 * ⚠️ 永远是"先盘后对象存储"：盘上那份只是"恰好在这台机器上生成过"
 *    （`content/` 已经不在生产镜像里），谁有就用谁；都没有返回 null。
 * ⚠️ 包络重算（services/audio-envelope.ts）也用它 —— 音频只有这一个住处，
 *    "从哪读字节"不该有第二份实现。
 */
export async function readStandardAudioBytes(
  articleId: string,
  accent: AudioAccent = 'us',
): Promise<Uint8Array | null> {
  const key = audioKeyOf(articleId, accent)
  return (await readStaticFile(key)) ?? (await readFromStorage(key))
}

export async function standardAudioMs(
  articleId: string,
  accent: AudioAccent = 'us',
): Promise<number | null> {
  const key = audioKeyOf(articleId, accent)
  /**
   * ⚠️⚠️ **缓存键不能只靠 `staticFileStamp`** ✗ —— 盘上没有那个文件时它是 `null` ✓
   *    而 `content/` 已经不在仓库里了 ✗ ⇒ ⚠️ 永远 miss ⇒ ⭐ 每个请求都重下一次音频 ✗✗
   * ⭐ 用对象存储的 key 当戳（⭐ 音频极少变 ✓ 变了换 key ✓）
   */
  const stamp = (await staticFileStamp(key)) ?? 'store:' + key
  const cacheKey = articleId + ':' + accent
  const hit = cache.get(cacheKey)
  if (hit && hit.stamp === stamp) return hit.ms

  let value: number | null = null
  try {
    /**
     * ⚠️⚠️ 路径必须走 audioKeyOf（它返回 content/audio/{id}.mp3）——
     *    静态资源的根目录是**仓库根 / /app**，不是 content/ 那一层
     *    （正文路径里自带 content/ 这一段，见 services/content.ts 的注释）。
     *    我第一版写成 'audio/{id}.mp3' ⇒ 永远读不到文件 ⇒ 时长永远不显示，
     *    而且**不报错**。用 audioKeyOf 就不会再犯：磁盘路径与对象存储 key 同源。
     */
    // ⭐ 两处来源【只取一次】: 盘上文件（本机联调 ✓）或对象存储（云端 ✓）
    const bytes = await readStandardAudioBytes(articleId, accent)
    if (bytes) {
      value = mp3DurationMs(Buffer.from(bytes))
      if (value === null) warnMissing(articleId, '文件在、但解析不出时长（编码不认？）')
    } else {
      /**
       * ⚠️⚠️ **文件不在** —— 2026-10 那次事故（音频被误删）在这里是完全静默的：
       *    时长只是变成 null，接口照样 200，用户看到的只是"句子上面的时长没了"。
       *    ⇒ 加一条**每个 id 只打一次**的告警，让这种事故有迹可循。
       */
      warnMissing(articleId, 'content/audio/' + articleId + '.mp3 不在盘上')
    }
  } catch (err) {
    console.warn('[audio] 读标准音算时长失败（articleId=' + articleId + '）：' + (err as Error).message)
  }
  cache.set(cacheKey, { stamp, ms: value })
  return value
}

/**
 * ⭐ 卡片上要的标准音：可播引用 + 时长。
 * ⚠️ 没有标准音时返回 null —— 客户端据此**不渲染播放入口**，
 *    而不是渲染一个点了 404 的按钮（同 audioRefOf 的约定）。
 */
export async function standardAudioOf(article: {
  id: string
  standardAudioUs: string | null
  standardAudioUk: string | null
  /** ⭐ 时长已经在库里（admin 上传音频时量好存下的） */
  standardAudioMsUs?: number | null
  standardAudioMsUk?: number | null
}): Promise<{ full: string; kind: 'cloud' | 'http'; durationMs: number | null } | null> {
  /**
   * ⭐ **美音优先，缺了就拿英音**（prd §8.2：库里只有一种口音就用那唯一的一种）。
   * ⚠️ 当前阶段端侧还没有口音偏好（B118 未做），所以这里固定按美音 → 英音回退。
   */
  const accent: AudioAccent = article.standardAudioUs ? 'us' : 'uk'
  const ref = audioRefOf(article, accent)
  if (!ref) return null
  /**
   * ⭐⭐ **优先用库里那一列** —— 它是**写入时**量好的元数据 ✓ 零成本 ✓
   * ⚠️ 只有老内容（迁移之前入库的）才退回**读文件现算** ✓ ——
   *    那条路依赖 `content/audio/` ✗ 而那个目录**已经不在生产镜像里** ✓
   *    ⇒ 没回填过的老内容会显示成"没有时长" ✓（不是 0 ✓ 见下面 standardAudioMs 的说明）
   */
  const stored = accent === 'uk' ? article.standardAudioMsUk : article.standardAudioMsUs
  const durationMs =
    typeof stored === 'number' && stored > 0 ? stored : await standardAudioMs(article.id, accent)
  return { full: ref.full, kind: ref.kind, durationMs }
}
