import { describe, expect, it } from 'vitest'

import {
  ageFromBirthDate,
  ageInvalid,
  birthDateBounds,
  birthDateForAge,
  canSubmitProfile,
  localDateString,
  nicknameErrorVisible,
  nicknameIssue,
  nicknameLength,
  profileFormDirty,
} from './profile-form-rules'

describe('资料表单规则：昵称', () => {
  it('按 Unicode 字符计数，并按 trim 后的字数判断 1–10', () => {
    expect(nicknameLength('  句拼  ')).toBe(2)
    expect(nicknameLength('😀'.repeat(10))).toBe(10)
    expect(nicknameIssue('')).toBe('empty')
    expect(nicknameIssue('   ')).toBe('empty')
    expect(nicknameIssue('一二三四五六七八九十')).toBe('')
    expect(nicknameIssue('一二三四五六七八九十一')).toBe('too-long')
  })

  it('初始空不标红；超长立刻标红；空着失焦后标红', () => {
    expect(nicknameErrorVisible('', false)).toBe(false)
    expect(nicknameErrorVisible('', true)).toBe(true)
    expect(nicknameErrorVisible('12345678901', false)).toBe(true)
    expect(nicknameErrorVisible('昵称', false)).toBe(false)
  })

  it('昵称有效 + 已同意条款 + 年龄未超界，才允许提交', () => {
    expect(canSubmitProfile({ nickname: '小句', agreed: true, age: null })).toBe(true)
    expect(canSubmitProfile({ nickname: '小句', agreed: false, age: 20 })).toBe(false)
    expect(canSubmitProfile({ nickname: '   ', agreed: true, age: 20 })).toBe(false)
    expect(canSubmitProfile({ nickname: '一二三四五六七八九十一', agreed: true, age: 20 })).toBe(false)
    expect(canSubmitProfile({ nickname: '小句', agreed: true, age: 5 })).toBe(false)
    expect(canSubmitProfile({ nickname: '小句', agreed: true, age: 121 })).toBe(false)
  })
})

describe('资料表单规则：年龄日期', () => {
  it('由出生日期折算周岁（生日前后差一岁）', () => {
    expect(ageFromBirthDate('1996-12-18', '2026-12-18')).toBe(30)
    expect(ageFromBirthDate('1996-12-19', '2026-12-18')).toBe(29)
    expect(ageFromBirthDate('2026-12-19', '2026-12-18')).toBeNull()
    expect(ageFromBirthDate('2026-02-30', '2026-12-18')).toBeNull()
  })

  it('已填年龄必须是 6–120 的整数；空年龄合法', () => {
    expect(ageInvalid(null)).toBe(false)
    expect(ageInvalid(6)).toBe(false)
    expect(ageInvalid(120)).toBe(false)
    expect(ageInvalid(5)).toBe(true)
    expect(ageInvalid(121)).toBe(true)
    expect(ageInvalid(12.5)).toBe(true)
  })

  it('反向给出可选中日期；闰日会收束到当月最后一天', () => {
    expect(birthDateForAge(30, '2026-12-18')).toBe('1996-12-18')
    expect(birthDateForAge(1, '2028-02-29')).toBe('2027-02-28')
    expect(ageFromBirthDate(birthDateForAge(30, '2026-12-18'), '2026-12-18')).toBe(30)
  })

  it('日期选择范围覆盖 6–120 岁；本地日期是 picker 的 YYYY-MM-DD', () => {
    expect(birthDateBounds('2026-12-18')).toEqual({ start: '1906-12-18', end: '2020-12-18' })
    expect(localDateString(new Date(2026, 11, 18, 9, 30))).toBe('2026-12-18')
  })
})

describe('资料表单规则：修改资料页的 dirty 判断', () => {
  const initial = { nickname: '句拼', genderIndex: 1, age: 20, bio: '你好' }

  it('没有任何改动 → 不 dirty（包括只加首尾空格 / 简介不比较）', () => {
    expect(profileFormDirty(initial, { ...initial }, { avatarChanged: false, compareBio: true })).toBe(false)
    expect(profileFormDirty(initial, { ...initial, nickname: '  句拼  ' }, { avatarChanged: false, compareBio: true })).toBe(false)
    expect(profileFormDirty(initial, { ...initial, bio: '完全不同' }, { avatarChanged: false, compareBio: false })).toBe(false)
  })

  it('昵称 / 性别 / 年龄 / 简介 / 新头像任一有效改动 → dirty', () => {
    const opts = { avatarChanged: false, compareBio: true }
    expect(profileFormDirty(initial, { ...initial, nickname: '新名字' }, opts)).toBe(true)
    expect(profileFormDirty(initial, { ...initial, genderIndex: 2 }, opts)).toBe(true)
    expect(profileFormDirty(initial, { ...initial, age: 21 }, opts)).toBe(true)
    expect(profileFormDirty(initial, { ...initial, bio: '新简介' }, opts)).toBe(true)
    expect(profileFormDirty(initial, { ...initial }, { avatarChanged: true, compareBio: true })).toBe(true)
  })
})
