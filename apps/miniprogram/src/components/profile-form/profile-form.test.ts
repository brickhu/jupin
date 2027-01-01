import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf8')
const WXML = read('profile-form.wxml').replace(/<!--[\s\S]*?-->/g, ' ')
const FLAT = WXML.replace(/\s+/g, ' ')
const TS = read('profile-form.ts').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
const JSON_SRC = JSON.parse(read('profile-form.json')) as {
  styleIsolation?: string
  usingComponents?: Record<string, string>
}

/**
 * ⭐ 资料表单的守门：加入页 / 修改资料页共用同一份布局、控件、校验与提交状态；
 *    《录音采集协议》与 footer 只在加入页出现，修改资料页在原协议位显示一行加入时间灰字。
 * ⚠️ 不让裸 input / textarea 或未注册的新控件回到这份表单里。
 */
describe('profile-form 的统一表单', () => {
  it('样式隔离与全部共享控件都注册在 usingComponents', () => {
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
    expect(JSON_SRC.usingComponents).toMatchObject({
      'ui-avatar-picker': '/components/ui-avatar-picker/ui-avatar-picker',
      'ui-button': '/components/ui-button/ui-button',
      'ui-checkbox': '/components/ui-checkbox/ui-checkbox',
      'ui-field': '/components/ui-field/ui-field',
      'ui-input': '/components/ui-input/ui-input',
      'ui-select': '/components/ui-select/ui-select',
      'ui-textarea': '/components/ui-textarea/ui-textarea',
    })
  })

  it('不再直接写原生 input / textarea；加入页四块按头像 → 表单 → 授权协议 → 按钮排布', () => {
    expect(WXML).not.toMatch(/<(?:input|textarea)\b/)
    expect(WXML).toContain('<view class="flex flex-col gap-8">')
    const order = ['<ui-avatar-picker', '<ui-field label="{{copy.nickname}}"', '<ui-checkbox', '<ui-button']
      .map((needle) => FLAT.indexOf(needle))
    expect(order.every((i) => i >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('昵称：必填标记 / 错误态 / 微信昵称能力 / 服务端 32 字上限（本地校验 10 字）', () => {
    expect(FLAT).toContain('<ui-field label="{{copy.nickname}}" required="{{true}}" error="{{nicknameError}}" disabled="{{saving}}">')
    for (const attr of [
      '<ui-input type="nickname"',
      'maxlength="{{32}}"',
      'placeholder="{{copy.nicknamePlaceholder}}"',
      'value="{{nickname}}"',
      'focus="{{focusNickname}}"',
      'bind:valuechange="onNickname"',
      'bind:blur="onNicknameBlur"',
    ]) {
      expect(FLAT, attr).toContain(attr)
    }
  })

  it('性别与年龄走同一个 ui-select：日期选择器、统一 placeholder、可回传错误态', () => {
    expect(FLAT).toContain('<ui-field label="{{copy.gender}}" disabled="{{saving}}">')
    expect(FLAT).toContain('mode="selector"')
    expect(FLAT).toContain('placeholder="{{copy.tapToChoose}}"')
    expect(FLAT).toContain('bind:change="onGender"')
    expect(FLAT).toContain('<ui-field label="{{copy.age}}" error="{{ageError}}" disabled="{{saving}}">')
    expect(FLAT).toContain('mode="date"')
    expect(FLAT).toContain('placeholder="{{copy.datePlaceholder}}"')
    expect(FLAT).toContain('start="{{birthDateStart}}" end="{{birthDateEnd}}"')
    expect(FLAT).toContain('bind:change="onAgeChange"')
  })

  it('简介只在 showBio=true 时出现，仍走 ui-textarea 且自动增高', () => {
    expect(FLAT).toContain('<block wx:if="{{showBio}}">')
    expect(FLAT).toContain('<ui-field label="{{copy.bioLabel}}" vertical="{{true}}" disabled="{{saving}}">')
    for (const attr of [
      '<ui-textarea maxlength="{{200}}"',
      'auto-height="{{true}}"',
      'placeholder="{{copy.bioPlaceholder}}"',
      'value="{{bio}}"',
      'bind:valuechange="onBio"',
    ]) {
      expect(FLAT, attr).toContain(attr)
    }
  })

  it('勾选控件与确认按钮：授权协议文案、按钮 lg + accent、loading / disabled 双向联动', () => {
    expect(FLAT).toContain('<ui-checkbox checked="{{agreed}}" disabled="{{saving}}" bind:change="onAgreeChange" />')
    expect(WXML).toContain('{{copy.agreementTitle}}')
    for (const attr of [
      '<ui-button variant="fill" color="accent" size="lg" roundness="full" width="full"',
      'loading="{{saving}}"',
      'disabled="{{!canSubmit}}"',
      'bind:press="onSubmit"',
      '>{{submitLabel}}</ui-button>',
    ]) {
      expect(FLAT, attr).toContain(attr)
    }
  })

  it('授权协议与 footer 只在加入页显示；修改资料页用一行灰字显示加入时间', () => {
    expect(FLAT).toContain('<view wx:if="{{registerMode}}" class="flex items-center justify-center gap-2">')
    expect(FLAT).toContain('<view wx:if="{{registerMode}}" class="fixed left-0 right-0 bottom-[calc(32rpx_+_env(safe-area-inset-bottom))] z-[1] px-6 text-center pointer-events-none">')
    expect(FLAT).toContain('<text wx:if="{{!registerMode}}" class="block text-center text-sm text-page-on/45">{{joinedAtText}}</text>')
    expect(TS).toContain('joinedAtText: formatJoinedAt(p?.createdAt)')
    // 修改资料页没有授权协议可勾，不要求 agreed 状态
    expect(TS).toContain('agreed: this.data.registerMode !== true || this.data.agreed === true')
  })

  it('加入页勾选《录音采集协议》，标题是独立二级页链接，注册成功才记同意', () => {
    expect(FLAT).toContain('<navigator url="{{agreementUrl}}" hover-class="opacity-60">')
    expect(FLAT).toContain('{{copy.agreementTitle}}')
    expect(FLAT).not.toContain('服务条款')
    expect(TS).toContain('agreementUrl: ROUTES.voiceAgreement.url')
    expect(TS).toContain('markVoiceConsent()')
    expect(TS.indexOf('await register(base)')).toBeLessThan(TS.indexOf('markVoiceConsent()'))
  })

  it('提交中所有可交互表单控件都 disabled；加入页 footer 文案 xs 且固定在安全区上方 16px', () => {
    const controls = FLAT.match(/<(ui-avatar-picker|ui-input|ui-select|ui-checkbox|ui-textarea)\b[^>]*>/g) ?? []
    expect(controls.length).toBeGreaterThanOrEqual(6)
    for (const tag of controls) expect(tag).toContain('disabled="{{saving}}"')
    expect(FLAT).toContain('bottom-[calc(32rpx_+_env(safe-area-inset-bottom))]')
    expect(FLAT).toContain('text-xs')
    expect(WXML).toContain('wx:for="{{footerLines}}"')
  })

  it('提交：未通过校验不执行；busy / saved / failed 事件与 finally 释放状态都在', () => {
    expect(TS).toContain('if (this.data.saving || !this.data.canSubmit) return')
    expect(TS).toContain("this.triggerEvent('busychange', { saving: true })")
    expect(TS).toContain("this.triggerEvent('busychange', { saving: false })")
    expect(TS).toContain("this.triggerEvent('saved')")
    expect(TS).toContain("this.triggerEvent('failed', { message: failure })")
    expect(TS).toContain('this.setData({ saving: false })')
    expect(TS).toContain('footerLines: [...BRAND.profileFooter]')
  })

  it('修改资料页：没有有效改动时 canSubmit=false；选新头像 / 改简介也会重算', () => {
    expect(TS).toContain('const changed = profileFormDirty(')
    expect(TS).toContain('this.data.initialProfile,')
    expect(TS).toContain('(this.data.registerMode === true || changed)')
    expect(TS).toContain('initialProfile,')
    expect(TS).toContain("this.setData({ avatarPath, avatarSrc: avatarPath })")
    expect(TS).toContain("this.setData({ bio: e.detail?.value ?? '' })")
    expect(TS).toContain("'nickname, nicknameTouched, agreed, age, ageError, registerMode, showBio, avatarPath, bio, genderIndex, initialProfile'")
  })

  it('修改资料保存成功后把新值设为基线，按钮重新禁用（页面不跳走）', () => {
    expect(TS).toContain('if (!this.data.registerMode) this.markSavedProfile()')
    expect(TS).toContain('markSavedProfile()')
    expect(TS).toContain('canSubmit: false,')
    expect(TS).toContain("avatarPath: '',")
  })
})
