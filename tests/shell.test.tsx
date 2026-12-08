import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp } from './support/render-app'

function mainNav() {
  return screen.getByRole('navigation', { name: 'Основная навигация' })
}

function categoryButtons() {
  return within(mainNav()).queryAllByRole('button')
}

describe('оболочка приложения', () => {
  it('показывает калькулятор юаней администратору на широкой оболочке', async () => {
    await renderApp({ role: 'admin', path: '/forge/yuan' })
    expect(
      await screen.findByRole('heading', { name: 'Юани' }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole('textbox', { name: 'Курс голды' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveClass('max-w-none')
  })

  it('показывает участнику калькулятор юаней', async () => {
    await renderApp({ role: 'member', path: '/forge/yuan' })
    expect(
      await screen.findByRole('heading', { name: 'Юани' }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole('textbox', { name: 'Курс голды' }),
    ).toBeInTheDocument()
  })

  it('показывает калькулятор кузни на широкой оболочке', async () => {
    await renderApp({ role: 'admin', path: '/forge/gods' })
    expect(
      await screen.findByRole('heading', { name: 'Боги' }),
    ).toBeInTheDocument()
    expect(await screen.findAllByLabelText('Уровень')).toHaveLength(6)
    expect(screen.getByRole('main')).toHaveClass('max-w-none')
  })

  it('показывает заглушку кузни неадминистратору', async () => {
    await renderApp({ role: 'member', path: '/forge/gods' })
    expect(
      await screen.findByRole('heading', { name: 'Раздел в разработке' }),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('Уровень')).not.toBeInTheDocument()
  })

  it('гость видит «Вход», но не категорию кузни', async () => {
    await renderApp({ role: 'guest' })
    const banner = await screen.findByRole('banner')
    expect(within(banner).getByRole('link', { name: 'Вход' })).toHaveAttribute(
      'href',
      '/login',
    )
    expect(categoryButtons()).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Открыть меню' })).toBeNull()
  })

  it.each(['applicant', 'reader'] as const)(
    'роль %s не видит категорию кузни',
    async (role) => {
      await renderApp({ role })
      expect(
        await screen.findByRole('link', { name: 'Аккаунт' }),
      ).toBeInTheDocument()
      expect(categoryButtons()).toHaveLength(0)
    },
  )

  it('член клана видит категорию калькулятора', async () => {
    await renderApp({ role: 'member' })
    await screen.findByRole('link', { name: 'Аккаунт' })
    expect(categoryButtons().map((button) => button.textContent)).toEqual([
      'Клан',
      'Сообщество',
      'Калькулятор',
      'Murr Arena',
    ])
  })

  it('администратор видит пять категорий', async () => {
    await renderApp({ role: 'admin' })
    await screen.findByRole('link', { name: 'Аккаунт' })
    expect(categoryButtons().map((button) => button.textContent)).toEqual([
      'Клан',
      'Сообщество',
      'Калькулятор',
      'Murr Arena',
      'Управление',
    ])
  })

  it('категории не показывают рамку клавиатурного фокуса', async () => {
    await renderApp({ role: 'admin' })
    await screen.findByRole('link', { name: 'Аккаунт' })
    expect(categoryButtons()).toHaveLength(5)
    for (const button of categoryButtons()) {
      expect(button).toHaveClass('focus-visible:outline-none')
    }
  })

  it('открытие второй категории закрывает первую (HOM-03)', async () => {
    await renderApp({ role: 'admin' })
    const [clan, community] = categoryButtons()
    if (!clan || !community) {
      throw new Error('Нет категорий')
    }
    fireEvent.keyDown(clan, { key: 'Enter' })
    expect(
      await screen.findByRole('menuitem', { name: 'События' }),
    ).toBeInTheDocument()
    fireEvent.keyDown(community, { key: 'Enter' })
    expect(
      await screen.findByRole('menuitem', { name: 'Публикации' }),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(
        screen.queryByRole('menuitem', { name: 'События' }),
      ).not.toBeInTheDocument(),
    )
    expect(screen.getAllByRole('menu')).toHaveLength(1)
  })

  it('выбор раздела закрывает меню и выделяет активный раздел', async () => {
    const { router } = await renderApp({ role: 'member' })
    const [clan] = categoryButtons()
    if (!clan) {
      throw new Error('Нет категорий')
    }
    fireEvent.keyDown(clan, { key: 'Enter' })
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Голосование' }),
    )
    await waitFor(() => expect(router.state.location.pathname).toBe('/votes'))
    await waitFor(() =>
      expect(screen.queryByRole('menu')).not.toBeInTheDocument(),
    )
    expect(clan).toHaveAttribute('data-active')
    fireEvent.keyDown(clan, { key: 'Enter' })
    expect(
      await screen.findByRole('menuitem', { name: 'Голосование' }),
    ).toHaveAttribute('aria-current', 'page')
  })

  it('член клана получает бургер с теми же разделами', async () => {
    await renderApp({ role: 'member', path: '/events' })
    const burger = await screen.findByRole('button', { name: 'Открыть меню' })
    fireEvent.click(burger)
    const panel = await screen.findByRole('dialog', { name: 'Murr клан' })
    expect(
      within(panel).getByRole('link', { name: 'События' }),
    ).toHaveAttribute('aria-current', 'page')
    expect(
      within(panel).queryByRole('link', { name: 'Заявки' }),
    ).not.toBeInTheDocument()
    fireEvent.click(within(panel).getByRole('link', { name: 'Состав' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    )
    await waitFor(() => expect(burger).toHaveFocus())
  })
})
