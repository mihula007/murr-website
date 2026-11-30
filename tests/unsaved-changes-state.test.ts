import { describe, expect, it } from 'vitest'
import {
  isAnyUnsavedFormDirty,
  registerUnsavedForm,
} from '@/hooks/unsaved-changes-state'

describe('общий статус несохранённых форм', () => {
  it('сбрасывается после того, как форма сохранена или закрыта', () => {
    const removeDirty = registerUnsavedForm(Symbol('form'))

    expect(isAnyUnsavedFormDirty()).toBe(true)
    removeDirty()
    expect(isAnyUnsavedFormDirty()).toBe(false)
  })

  it('остаётся активным, пока открыта хотя бы одна несохранённая форма', () => {
    const closeFirst = registerUnsavedForm(Symbol('first'))
    const closeSecond = registerUnsavedForm(Symbol('second'))

    closeFirst()
    expect(isAnyUnsavedFormDirty()).toBe(true)
    closeSecond()
    expect(isAnyUnsavedFormDirty()).toBe(false)
  })
})
