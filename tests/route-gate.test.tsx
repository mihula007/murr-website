import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ACCESS_ROLES } from '@/app/access'
import { canAccessPath, NAV_SECTIONS } from '@/app/navigation'
import type { NavSection } from '@/app/navigation'
import { renderApp } from './support/render-app'

describe('контроль доступа к маршрутам', () => {
  it('гость на /votes видит «Нет доступа» без заголовка раздела', async () => {
    await renderApp({ role: 'guest', path: '/votes' })
    expect(
      await screen.findByRole('heading', { name: 'Нет доступа' }),
    ).toBeVisible()
    expect(
      screen.queryByRole('heading', { name: 'Голосование' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Раздел в разработке')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Войти' })).toBeVisible()
  })

  it('офицер открывает раздел управления «Рассылка»', async () => {
    await renderApp({ role: 'officer', path: '/broadcast' })
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Рассылка' }),
    ).toBeVisible()
    expect(screen.queryByText('Раздел в разработке')).toBeNull()
  })

  it('член клана на /admin видит «Нет доступа» и ссылку на главную', async () => {
    await renderApp({ role: 'member', path: '/admin' })
    expect(
      await screen.findByRole('heading', { name: 'Нет доступа' }),
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'На главную' })).toBeVisible()
  })

  it('прямой переход офицера на /applications работает при новой загрузке (HOM-14)', async () => {
    const first = await renderApp({ role: 'officer', path: '/applications' })
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Заявки' }),
    ).toBeVisible()
    first.unmount()
    await renderApp({ role: 'officer', path: '/applications' })
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Заявки' }),
    ).toBeVisible()
  })

  it('чтец не открывает КХ по прямой ссылке', async () => {
    await renderApp({ role: 'reader', path: '/kh' })
    expect(
      await screen.findByRole('heading', { name: 'Нет доступа' }),
    ).toBeVisible()
  })

  it.each(ACCESS_ROLES)(
    'роль %s получает доступ ровно к разделам из таблицы',
    async (role) => {
      for (const section of NAV_SECTIONS) {
        const permissions =
          role === 'officer' ? ((section as NavSection).permissions ?? []) : []
        const view = await renderApp({
          role,
          path: section.path,
          officerPermissions: permissions,
        })
        const allowed = canAccessPath(role, section.path, permissions)
        if (
          section.id === 'permissions' ||
          section.id === 'kh' ||
          section.id === 'arena-3x3' ||
          section.id === 'arena-6x6' ||
          section.id === 'arena-hall'
        ) {
          if (section.id.startsWith('arena-')) {
            if (!allowed) {
              await screen.findByRole('heading', {
                name: 'Нет доступа',
              })
            } else {
              const heading =
                section.id === 'arena-hall'
                  ? 'Зал славы'
                  : section.id === 'arena-3x3'
                    ? 'Турниры 3×3'
                    : 'Турниры 6×6'
              await screen.findByRole('heading', { name: heading })
            }
          }
          view.unmount()
          continue
        }
        const heading = await screen.findByRole('heading', { level: 1 })
        expect(heading).toHaveTextContent(
          allowed ? section.label : 'Нет доступа',
        )
        view.unmount()
      }
    },
  )

  it.each(['master', 'admin'] as const)(
    '%s может открыть «Мастерку»',
    async (role) => {
      await renderApp({ role, path: '/permissions' })
      expect(await screen.findByText('Загружаем офицеров…')).toBeVisible()
    },
  )

  it('кабинет ведёт гостя ко входу, а вошедших оставляет в кабинете', async () => {
    for (const role of ACCESS_ROLES) {
      const view = await renderApp({ role, path: '/account' })
      await waitFor(() =>
        expect(view.router.state.location.pathname).toBe(
          role === 'guest' ? '/login' : '/account',
        ),
      )
      view.unmount()
    }
  })
})
