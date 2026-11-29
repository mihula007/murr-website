import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { YuanCalculatorPage } from '@/features/forge/yuan-calculator-page'

describe('страница калькулятора юаней', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('сразу пересчитывает сумму с выбранным бонусом покупки', () => {
    render(<YuanCalculatorPage userId="account-1" />)
    const rate = screen.getByRole('textbox', { name: 'Курс голды' })

    expect(screen.getByRole('radio', { name: '+30%' })).toBeChecked()
    fireEvent.change(rate, { target: { value: '1' } })
    expect(screen.getByText(/10\s+832\s+025,12/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: '+40%' }))
    expect(screen.getByText(/10\s+058\s+309,04/)).toBeInTheDocument()
  })

  it('объясняет неверный курс и не показывает для него результат', () => {
    render(<YuanCalculatorPage userId="account-1" />)
    const rate = screen.getByRole('textbox', { name: 'Курс голды' })
    fireEvent.change(rate, { target: { value: '0' } })
    fireEvent.blur(rate)

    expect(screen.getByText('Проверьте значение')).toBeInTheDocument()
    expect(
      screen.queryByText(/руб\. за 1 млн игровых юаней/),
    ).not.toBeInTheDocument()
  })

  it('восстанавливает значения тому же аккаунту, но не другому', () => {
    const first = render(<YuanCalculatorPage userId="account-1" />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Курс голды' }), {
      target: { value: '2' },
    })
    fireEvent.click(screen.getByRole('radio', { name: '+40%' }))
    first.unmount()

    const restored = render(<YuanCalculatorPage userId="account-1" />)
    expect(screen.getByRole('textbox', { name: 'Курс голды' })).toHaveValue('2')
    expect(screen.getByRole('radio', { name: '+40%' })).toBeChecked()
    restored.unmount()

    render(<YuanCalculatorPage userId="account-2" />)
    expect(screen.getByRole('textbox', { name: 'Курс голды' })).toHaveValue('')
    expect(screen.getByRole('radio', { name: '+30%' })).toBeChecked()
  })
})
