import { BRAND } from '@jushuo/shared'
import type { Gender } from '@jushuo/shared'

import { CLOUD_ENV_ID } from '../../config'
import { getUserId, register, saveProfile } from '../../lib/api/client'
import { resolveCloudFileUrl } from '../../lib/cloud-file'
import { refreshMe } from '../../lib/join'
import { requireIdentity } from '../../lib/auth'
import { ROUTES } from '../../lib/app-routes'
import { markVoiceConsent } from '../../lib/voice-consent'
import * as me from '../../lib/store'
import { joinedAtText as formatJoinedAt } from '../../lib/time'
import {
  ageFromBirthDate,
  ageInvalid,
  birthDateBounds,
  birthDateForAge,
  canSubmitProfile,
  localDateString,
  nicknameErrorVisible,
  profileFormDirty,
} from './profile-form-rules'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐ 资料表单 —— 「加入句拼」和「修改资料」共用同一个。
 *
 * 加入页四块：头像 → 输入表单 → 《录音采集协议》同意 → 确认按钮（根布局 gap-8），
 * 两行定位文案固定在底部安全区上方 16px；修改资料页不显示协议与底部文案。
 *
 * ⚠️ 两个页面的差别用属性传进来：
 *    · submitLabel —— 按钮说「确认加入」还是「保存」
 *    · autoFocus   —— 新人要自动聚焦昵称框，来改资料的人不要
 *    · showBio     —— 修改资料页保留简介；加入页不展示简介
 *    · registerMode—— 加入页提交时调 register()；这是全站唯一会建 users 行的地方，
 *                      同时决定是否显示协议与底部 footer（修改资料页都不显示）
 *
 * ⚠️⚠️ 头像有两个字段，别合并：
 *    · avatarSrc  —— 显示用。已有头像先换成临时地址；用户重新选后立即换成本地临时路径。
 *    · avatarPath —— 仅当用户重新选了头像时才有值；提交时只有它非空才上传。
 *
 * ⚠️ 校验规则住 profile-form-rules.ts：
 *    · 昵称必填且 10 个 Unicode 字符内；超长 / 空白失焦时 label 红
 *    · 加入页必须勾选《录音采集协议》（修改资料页不展示）；年龄选填，由出生日期折算为 6–120 岁
 *    · 协议标题是独立可点的二级页链接；勾选只同意当前版本的录音采集授权，注册成功才记下
 *    · canSubmit=false 时确认按钮 disabled；修改资料页无改动也禁用；saving 时全表单禁用
 *
 * ⚠️ 保存这一步必须共用：头像上传换 fileID → 落库 → 用返回更新全局 state。
 *    两个页面各抄一份，行为迟早会分叉。
 * ⚠️ profile-form.json 的 styleIsolation: apply-shared 不能删 —— UnoCSS 在 app.wxss。
 */

/** 等页面转场结束再聚焦：转场还没完就弹键盘，两者抢位置，看起来像卡住 */
const FOCUS_AFTER_MS = 320

/** 性别选择器的展示值 —— 下标与 GENDER_VALUES 一一对应；0 表示不填 */
const GENDER_OPTIONS = [COPY.messages.components.profileForm.genderOptions, COPY.messages.components.profileForm.genderOptions2, COPY.messages.components.profileForm.genderOptions3]
const GENDER_VALUES: (Gender | null)[] = [null, 'male', 'female']

/** 未填年龄时，打开日期选择器的初始落点（只影响默认滚到的位置，不代表已选择） */
const DEFAULT_AGE_FOR_PICKER = 24

Component({
  properties: {
    /** 提交按钮文案 */
    submitLabel: { type: String, value: COPY.messages.components.profileForm.Value },
    /**
     * 要不要自动聚焦昵称框。
     * ⚠️ 只在还没起过名字时才真的聚焦；已有昵称别弹键盘打扰他。
     */
    autoFocus: { type: Boolean, value: false },
    /** 是否显示简介 —— 修改资料页显示并提交，加入页不显示也不提交该字段 */
    showBio: { type: Boolean, value: false },
    /**
     * ⭐⭐ 这一份表单是加入（注册）还是修改资料。
     *    · true —— 提交时调 register()：全站唯一会建 users 行的地方。
     *      头像在注册成功后上传（云存储路径需要 uid），有头像时再 saveProfile 补上。
     *    · false —— 人已经在库里，走 saveProfile()；没身份说明受保护页被绕开，报一句人话。
     */
    registerMode: { type: Boolean, value: false },
  },

  data: {
    /** 显示中的头像地址（新选的本地路径，或已有头像换出来的临时地址） */
    copy: COPY.components.profileForm,
    avatarSrc: '',
    /** 只有重新选过头像时才有值 —— 空 = 不动库里那张 */
    avatarPath: '',
    nickname: '',
    genderOptions: GENDER_OPTIONS,
    genderIndex: 0,
    /** 0 = 空串，交给 ui-select 显示 placeholder */
    genderLabel: '',
    /** 日期选择器的 YYYY-MM-DD 值；age 是提交给服务端的周岁整数 */
    birthDate: '',
    birthDateStart: '',
    birthDateEnd: '',
    age: null as number | null,
    ageLabel: '',
    ageError: false,
    bio: '',
    focusNickname: false,
    saving: false,
    nicknameTouched: false,
    nicknameError: false,
    /** 加入页需勾选《录音采集协议》；修改资料页不展示协议，校验时视作已满足 */
    agreed: false,
    /** 《录音采集协议》的独立公开页（点击标题打开，不切换勾选） */
    agreementUrl: ROUTES.voiceAgreement.url,
    canSubmit: false,
    /** 定位文案唯一来源：packages/shared/src/brand.ts */
    footerLines: [...BRAND.profileFooter],
    /** 修改资料页的灰字「加入于…」；拿不到 createdAt 时为空串 */
    joinedAtText: '',
    /** 刚载入时的有效值快照 —— 修改资料页拿它判断“有没有改动” */
    initialProfile: { nickname: '', genderIndex: 0, age: null as number | null, bio: '' },
  },

  lifetimes: {
    attached() {
      const p = me.getState().userInfo
      const nickname = p?.nickname ?? ''
      const genderIndex = p?.gender === 'male' ? 1 : p?.gender === 'female' ? 2 : 0
      const today = localDateString()
      const bounds = birthDateBounds(today)
      const age = typeof p?.age === 'number' && !ageInvalid(p.age) ? p.age : null
      const birthDate = birthDateForAge(age ?? DEFAULT_AGE_FOR_PICKER, today)
      const bio = p?.bio ?? ''
      const initialProfile = {
        nickname: nickname.trim(),
        genderIndex,
        age,
        bio: bio.trim(),
      }

      this.setData(
        {
          nickname,
          genderIndex,
          genderLabel: genderIndex === 0 ? '' : GENDER_OPTIONS[genderIndex] ?? '',
          birthDate,
          birthDateStart: bounds.start,
          birthDateEnd: bounds.end,
          age,
          ageLabel: age === null ? '' : age + COPY.messages.common.ageUnit,
          ageError: false,
          bio,
          initialProfile,
          agreed: this.data.registerMode !== true,
          nicknameTouched: false,
          joinedAtText: formatJoinedAt(p?.createdAt),
        },
        () => this.refreshValidation(),
      )

      /**
       * ⭐ 已有头像先显示出来；换址是异步的，回来时若用户已经选了新头像就别覆盖。
       */
      const fileId = p?.avatarUrl ?? ''
      if (fileId) {
        void resolveCloudFileUrl(fileId).then((url) => {
          if (url && !this.data.avatarPath) this.setData({ avatarSrc: url })
        })
      }

      if (nickname) return
      if (!this.data.autoFocus) return
      // 新人这条路：不聚焦，用户会以为这里要自己编一个名字
      setTimeout(() => {
        if (!this.data.nickname) this.setData({ focusNickname: true })
      }, FOCUS_AFTER_MS)
    },
  },

  methods: {
    /** 把当前昵称 / 授权勾选 / 年龄翻成 label 错误态与按钮 disabled */
    refreshValidation() {
      const nickname = String(this.data.nickname ?? '')
      const changed = profileFormDirty(
        this.data.initialProfile,
        {
          nickname,
          genderIndex: this.data.genderIndex,
          age: this.data.age,
          bio: String(this.data.bio ?? ''),
        },
        {
          avatarChanged: String(this.data.avatarPath ?? '') !== '',
          compareBio: this.data.showBio === true,
        },
      )
      this.setData({
        nicknameError: nicknameErrorVisible(nickname, this.data.nicknameTouched === true),
        canSubmit:
          !this.data.ageError &&
          canSubmitProfile({
            nickname,
            agreed: this.data.registerMode !== true || this.data.agreed === true,
            age: this.data.age,
          }) &&
          (this.data.registerMode === true || changed),
      })
    },

    /**
     * 修改资料保存成功且留在当页：把当前有效值设为新基线并清掉已上传的本地头像路径，
     * 让按钮回到 disabled，直到用户再次修改（见 profileFormDirty）。
     */
    markSavedProfile() {
      this.setData(
        {
          initialProfile: {
            nickname: String(this.data.nickname ?? '').trim(),
            genderIndex: this.data.genderIndex,
            age: this.data.age,
            bio: String(this.data.bio ?? '').trim(),
          },
          avatarPath: '',
          canSubmit: false,
        },
        () => this.refreshValidation(),
      )
    },

    onChooseAvatar(e: WechatMiniprogram.CustomEvent<{ avatarUrl: string }>) {
      if (this.data.saving) return
      // 这只是临时路径，不是能落库的地址；提交时才上传（见 uploadAvatar）
      const avatarPath = e.detail?.avatarUrl ?? ''
      if (!avatarPath) return
      this.setData({ avatarPath, avatarSrc: avatarPath }, () => this.refreshValidation())
    },

    onNickname(e: WechatMiniprogram.Input) {
      this.setData({ nickname: e.detail?.value ?? '', nicknameTouched: true }, () => this.refreshValidation())
    },

    onNicknameBlur(e: WechatMiniprogram.Input) {
      const value = e.detail?.value ?? this.data.nickname
      this.setData({ nickname: value, nicknameTouched: true }, () => this.refreshValidation())
    },

    onGender(e: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
      const idx = Number(e.detail?.value)
      const genderIndex = Number.isInteger(idx) && idx >= 0 && idx < GENDER_OPTIONS.length ? idx : 0
      this.setData(
        {
          genderIndex,
          genderLabel: genderIndex === 0 ? '' : GENDER_OPTIONS[genderIndex] ?? '',
        },
        () => this.refreshValidation(),
      )
    },

    onAgeChange(e: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
      const value = String(e.detail?.value ?? '')
      const age = ageFromBirthDate(value, localDateString())
      const invalid = age === null || ageInvalid(age)
      this.setData(
        {
          birthDate: value,
          age: invalid ? null : age,
          ageLabel: invalid ? '' : String(age) + COPY.messages.common.ageUnit,
          ageError: invalid,
        },
        () => this.refreshValidation(),
      )
    },

    onBio(e: WechatMiniprogram.Input) {
      this.setData({ bio: e.detail?.value ?? '' }, () => this.refreshValidation())
    },

    onAgreeChange(e: WechatMiniprogram.CustomEvent<{ checked: boolean }>) {
      if (this.data.saving) return
      this.setData({ agreed: e.detail?.checked === true }, () => this.refreshValidation())
    },

    /** 整行文案也可点 —— 与勾选圆钮是同一个开关，不重复触发 */
    onToggleAgreement() {
      if (this.data.saving) return
      this.setData({ agreed: !this.data.agreed }, () => this.refreshValidation())
    },

    /**
     * 提交。invalid 时什么都不做（按钮也是 disabled 的）：
     * 这里是“静止”而不是“报错”——点一个看起来能点的按钮才弹提示，等于把没填说成事故。
     */
    async onSubmit() {
      if (this.data.saving || !this.data.canSubmit) return

      const nickname = this.data.nickname.trim()
      const gender = GENDER_VALUES[this.data.genderIndex] ?? null
      const age = this.data.age
      const bio = this.data.bio.trim() || null
      const base = {
        nickname,
        gender,
        age,
        ...(this.data.showBio ? { bio } : {}),
      }

      this.setData({ saving: true })
      this.triggerEvent('busychange', { saving: true })

      let failure = ''
      let succeeded = false
      try {
        if (this.data.registerMode) {
          /**
           * ⭐ 注册只能发生在加入页的这一次显式点击（用户 2026-09 定）。
           * ⚠️ 顺序不能反：先注册，才有 uid 用来传头像。
           */
          me.applyProfile(await register(base))
          /** 注册勾选是同意当前版本；注册成功才记录（失败不伪造同意） */
          if (this.data.agreed) markVoiceConsent()
        } else {
          await requireIdentity()
        }

        let fileId = ''
        if (this.data.avatarPath) {
          fileId = await this.uploadAvatar(this.data.avatarPath)
          if (!fileId) throw new Error(COPY.messages.components.profileForm.onSubmit)
        }

        /**
         * ⭐ 非注册模式必须 saveProfile；加入页只有上传了新头像才补这一下，
         *    昵称 / 性别 / 年龄已经在 register 里一起落库。
         */
        if (!this.data.registerMode || fileId) {
          const saved = await saveProfile({
            ...base,
            ...(fileId ? { avatarUrl: fileId } : {}),
          })
          me.applyProfilePatch(saved)
        }

        // 只补完整 /me 的派生数据；成功与否已经由上面的返回值定死，不 await。
        void refreshMe()
        succeeded = true
        // 修改资料页保存后不跳走：立刻把新值设为基线，按钮重新禁用
        if (!this.data.registerMode) this.markSavedProfile()
      } catch (err) {
        failure = (err as Error).message || COPY.messages.components.profileForm.onSubmit2
        console.warn('[profile-form] 提交失败：' + failure)
      } finally {
        this.setData({ saving: false })
        this.triggerEvent('busychange', { saving: false })
        if (succeeded) this.triggerEvent('saved')
        else this.triggerEvent('failed', { message: failure })
      }
    },

    /**
     * 头像上传到云开发对象存储。
     *
     * ⚠️ wx.cloud.uploadFile 不需要 uploadFile 合法域名，与录音上传同一条路。
     * ⚠️ 路径前缀必须是 avatars/ —— 服务端只接受这个前缀的 fileID。
     * ⚠️ 空 fileID 返回给调用方按失败处理，避免“选过头像却静默没有”。
     */
    async uploadAvatar(tempPath: string): Promise<string> {
      if (typeof wx.cloud?.uploadFile !== 'function') return ''
      const uid = getUserId()
      const ext = (tempPath.split('?')[0] ?? '').split('.').pop() ?? 'png'
      const safeExt = /^[A-Za-z0-9]{1,5}$/.test(ext) ? ext : 'png'
      const res = await wx.cloud.uploadFile({
        cloudPath: 'avatars/' + uid + '/' + Date.now() + '.' + safeExt,
        filePath: tempPath,
        config: { env: CLOUD_ENV_ID },
      })
      return res.fileID ?? ''
    },
  },
})
