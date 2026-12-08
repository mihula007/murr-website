import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callApi } from '@/lib/supabase/api'
import { AccessProvider, type AccessRole } from '@/app/access'
import { ArenaPage } from '@/features/arena/arena-page'

vi.mock('@/lib/supabase/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callApi: vi.fn<(route: string, body?: unknown) => Promise<unknown>>(),
}))
vi.mock('@/hooks/use-unsaved-changes-guard', () => ({
  useUnsavedChangesGuard: () => ({ dialog: null }),
}))

const api = vi.mocked(callApi)

function renderArena(
  format: '3x3' | '6x6',
  role: AccessRole = 'admin',
  officerPermissions: 'pvp.manage'[] = [],
) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AccessProvider role={role} officerPermissions={officerPermissions}>
        <ArenaPage format={format} />
      </AccessProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  api.mockReset()
  api.mockResolvedValue({ items: [], nextCursor: null })
})

describe('Murr Arena overview', () => {
  it.each([
    ['member', '3x3'],
    ['officer', '3x3'],
    ['master', '3x3'],
    ['member', '6x6'],
    ['officer', '6x6'],
    ['master', '6x6'],
  ] as const)('shows a placeholder to %s on %s', (role, format) => {
    renderArena(format, role)

    expect(screen.getByText('Раздел в разработке')).toBeVisible()
    expect(api).not.toHaveBeenCalled()
  })

  it.each([
    ['3x3', '3×3'],
    ['6x6', '6×6'],
  ] as const)(
    'shows the working %s page to administrators',
    async (format, label) => {
      renderArena(format)
      expect(
        await screen.findByRole('heading', { name: new RegExp(label) }),
      ).toBeVisible()
      expect(api).toHaveBeenCalledWith(
        'pvp/tournaments',
        expect.objectContaining({ format }),
      )
    },
  )

  it('shows the empty state and keeps tournament creation for an authorized organizer', async () => {
    renderArena('3x3', 'admin')
    expect(await screen.findByText('Турниров пока нет')).toBeVisible()
    expect(
      screen.getByRole('button', { name: /создать турнир/i }),
    ).toBeVisible()
  })

  it('creates a draft through three steps and previews the tournament without removed options', async () => {
    api.mockImplementation(async (route) =>
      route === 'pvp/tournament-create'
        ? { id: 'tournament-1' }
        : { items: [], nextCursor: null },
    )
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    expect(
      screen.getByRole('navigation', { name: 'Шаги создания турнира' }),
    ).toBeVisible()
    fireEvent.change(screen.getByLabelText('Название турнира'), {
      target: { value: 'Весенняя арена' },
    })
    fireEvent.change(screen.getByLabelText('Начало (МСК)'), {
      target: { value: '2027-01-10T20:00' },
    })
    fireEvent.change(screen.getByLabelText('Регистрация до (МСК)'), {
      target: { value: '2027-01-09T20:00' },
    })
    expect(
      screen.queryByLabelText('Подтверждение участия'),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByLabelText('Запасные участники'),
    ).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Запасные места')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Условия допуска')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(await screen.findByText('Шаг 2 из 3')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Участники' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(await screen.findByText('Шаг 3 из 3')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Проверка' })).toBeVisible()
    expect(screen.getAllByText('Весенняя арена').length).toBeGreaterThan(0)
    fireEvent.click(
      within(screen.getByRole('form', { name: 'Новый PvP-турнир' })).getByRole(
        'button',
        { name: 'Создать турнир' },
      ),
    )
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'pvp/tournament-create',
        expect.objectContaining({
          format: '3x3',
          title: 'Весенняя арена',
          startsAt: '2027-01-10T17:00:00.000Z',
        }),
      ),
    )
    const createCall = api.mock.calls.find(
      ([route]) => route === 'pvp/tournament-create',
    )
    expect(createCall?.[1]).not.toHaveProperty('conditions')
    expect(createCall?.[1]).not.toHaveProperty('allowReserves')
    expect(createCall?.[1]).not.toHaveProperty('reserveSlots')
    expect(createCall?.[1]).not.toHaveProperty('requireCheckIn')
    expect(createCall?.[1]).not.toHaveProperty('checkInOpensAt')
    expect(createCall?.[1]).not.toHaveProperty('checkInClosesAt')
  })

  it('returns to the first step to show required errors before creation', async () => {
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(
      within(screen.getByRole('form', { name: 'Новый PvP-турнир' })).getByRole(
        'button',
        { name: 'Создать турнир' },
      ),
    )
    expect(
      await screen.findByRole('heading', { name: 'Основное' }),
    ).toBeVisible()
    expect(screen.getByLabelText('Название турнира')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    expect(api).not.toHaveBeenCalledWith(
      'pvp/tournament-create',
      expect.anything(),
    )
  })

  it('uses the 6x6 format defaults in the participant step', async () => {
    renderArena('6x6', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(
      await screen.findByRole('heading', { name: 'Участники' }),
    ).toBeVisible()
    expect(screen.getByLabelText('Максимум участников')).toHaveValue(100)
    expect(screen.getByText('В команде будет 6 игроков.')).toBeVisible()
  })

  it('opens tournament details and loads member collections by cursor', async () => {
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 't-1',
              title: 'Кубок клана',
              format: '6x6',
              state: 'registration',
              starts_at: '2027-01-10T17:00:00.000Z',
              registration_closes_at: '2027-01-09T17:00:00.000Z',
              team_limit: 16,
              participant_limit: 100,
              reserve_slots: 0,
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'pvp/tournament') {
        return {
          id: 't-1',
          title: 'Кубок клана',
          format: '6x6',
          state: 'registration',
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 16,
          participant_limit: 100,
          reserve_slots: 0,
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('6x6')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Открыть турнир' }),
    )
    await waitFor(() =>
      expect(
        screen.getAllByRole('heading', { name: 'Кубок клана' }),
      ).toHaveLength(2),
    )
    expect(
      screen.getByText(/обычное событие клана для турнира не создаётся/i),
    ).toBeVisible()
    expect(
      screen.queryByText(/запасн|подтверждение участия/i),
    ).not.toBeInTheDocument()
    expect(api).toHaveBeenCalledWith(
      'pvp/tournament-entries',
      expect.objectContaining({ tournamentId: 't-1' }),
    )
    expect(api).toHaveBeenCalledWith(
      'pvp/tournament-teams',
      expect.objectContaining({ tournamentId: 't-1' }),
    )
    expect(api).toHaveBeenCalledWith(
      'pvp/tournament-matches',
      expect.objectContaining({ tournamentId: 't-1' }),
    )
  })

  it('lets the organizer close registration directly into team formation', async () => {
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 't-1',
              title: 'Кубок клана',
              format: '3x3',
              state: 'registration',
              starts_at: '2027-01-10T17:00:00.000Z',
              registration_closes_at: '2027-01-09T17:00:00.000Z',
              team_limit: 16,
              participant_limit: 48,
              reserve_slots: 0,
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'pvp/tournament') {
        return {
          id: 't-1',
          title: 'Кубок клана',
          format: '3x3',
          state: 'registration',
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 16,
          participant_limit: 48,
          reserve_slots: 0,
          settings: {},
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Открыть турнир' }),
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Закрыть регистрацию' }),
    )
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'pvp/tournament-transition',
        expect.objectContaining({
          tournamentId: 't-1',
          state: 'team_formation',
        }),
      ),
    )
  })

  it('does not show organizer controls to members', async () => {
    renderArena('6x6', 'member')
    expect(screen.getByText('Раздел в разработке')).toBeVisible()
    expect(screen.queryByText('Организатору')).not.toBeInTheDocument()
  })
})
