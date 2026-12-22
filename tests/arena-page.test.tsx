import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callApi } from '@/lib/supabase/api'
import { AccessProvider, type AccessRole } from '@/app/access'
import { ArenaPage } from '@/features/arena/arena-page'
import { arenaCreateFormSchema } from '@/features/arena/tournament-create-form'
import { AppError } from '@/lib/errors'
import { Toaster } from '@/components/ui/toaster'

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
  tournamentId?: string,
) {
  const rootRoute = createRootRoute({ component: Outlet })
  const threeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/arena/3x3',
    component: () => <ArenaPage format="3x3" tournamentId={tournamentId} />,
  })
  const sixRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/arena/6x6',
    component: () => <ArenaPage format="6x6" tournamentId={tournamentId} />,
  })
  const hallRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/arena/hall',
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([threeRoute, sixRoute, hallRoute]),
    history: createMemoryHistory({ initialEntries: [`/arena/${format}`] }),
  })
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AccessProvider role={role} officerPermissions={officerPermissions}>
        <RouterProvider router={router} />
        <Toaster />
      </AccessProvider>
    </QueryClientProvider>,
  )
}

async function chooseFutureDate(
  label: 'Начало (МСК)' | 'Регистрация до (МСК)',
) {
  fireEvent.click(screen.getByLabelText(label))
  fireEvent.click(
    await screen.findByRole('button', { name: 'Следующий месяц' }),
  )
  fireEvent.click(await screen.findByRole('button', { name: /^1 / }))
  fireEvent.click(await screen.findByRole('button', { name: 'Выбрать' }))
}

async function fillCreateDates() {
  await chooseFutureDate('Начало (МСК)')
  await chooseFutureDate('Регистрация до (МСК)')
}

async function fillCreateDatesInPast() {
  for (const label of ['Начало (МСК)', 'Регистрация до (МСК)'] as const) {
    fireEvent.click(screen.getByLabelText(label))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Предыдущий месяц' }),
    )
    fireEvent.click(await screen.findByRole('button', { name: /^1 / }))
    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать' }))
  }
}

beforeEach(() => {
  api.mockReset()
  api.mockImplementation(async (route) =>
    route === 'pvp/eligible-organizers'
      ? {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000001',
              nickname: 'Frost001',
              role: 'admin',
            },
          ],
          currentProfileId: '00000000-0000-4000-8000-000000000001',
        }
      : { items: [], nextCursor: null },
  )
})

describe('Arena registration broadcast', () => {
  const tournament = {
    id: '00000000-0000-4000-8000-000000000057',
    title: 'Кубок рассылки',
    format: '3x3',
    state: 'registration',
    starts_at: '2099-01-10T17:00:00.000Z',
    registration_closes_at: '2099-01-09T17:00:00.000Z',
    team_limit: 16,
    participant_limit: 48,
    registration_count: 0,
    registration_open: true,
    registration_available: true,
    current_user_registered: true,
    current_user_can_cancel_registration: true,
    settings: { description: 'Описание кубка' },
  }
  let count: number
  let sendError: boolean
  let sentChannels: string[]
  beforeEach(() => {
    count = 3
    sendError = false
    sentChannels = []
    api.mockImplementation(async (route, body) => {
      if (route === 'pvp/tournaments') {
        return { items: [tournament], nextCursor: null }
      }
      if (route === 'pvp/tournament') {
        return tournament
      }
      if (route === 'pvp/broadcast-preview') {
        return {
          channels: {
            telegram: { configured: true, count },
            max: { configured: true, count: count ? 2 : 0 },
            vk: { configured: false, count: 0 },
          },
        }
      }
      if (route === 'pvp/broadcast-send') {
        if (sendError) {
          throw new AppError('network')
        }
        sentChannels = (body as { channels: string[] }).channels
        return { recipients: 3, sent: 2, failed: 1 }
      }
      return { items: [], nextCursor: null }
    })
  })

  it('preselects configured channels, confirms the chosen recipients and reports partial delivery', async () => {
    renderArena('3x3')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Сделать рассылку' }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: 'Анонс регистрации',
    })
    const telegram = await within(dialog).findByRole('checkbox', {
      name: /Telegram/,
    })
    expect(telegram).toBeChecked()
    expect(within(dialog).getByRole('checkbox', { name: /MAX/ })).toBeChecked()
    expect(
      within(dialog).getByRole('checkbox', { name: /ВКонтакте/ }),
    ).toBeDisabled()
    expect(dialog).toHaveTextContent('Telegram: 3')
    expect(dialog).toHaveTextContent('MAX: 2')
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /MAX/ }))
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Отправить анонс' }),
    )
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(sentChannels).toEqual(['telegram'])
    expect(
      await screen.findByText(/Отправлено: 2\. Не доставлено: 1/),
    ).toBeVisible()
  })

  it('does not send when no recipients remain in selected channels', async () => {
    count = 0
    renderArena('3x3')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Сделать рассылку' }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: 'Анонс регистрации',
    })
    expect(await within(dialog).findByText(/Нет получателей/)).toBeVisible()
    expect(
      within(dialog).getByRole('button', { name: 'Отправить анонс' }),
    ).toBeDisabled()
  })

  it('keeps the confirmation open after a send failure', async () => {
    sendError = true
    renderArena('3x3')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Сделать рассылку' }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: 'Анонс регистрации',
    })
    await within(dialog).findByRole('checkbox', { name: /Telegram/ })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Отправить анонс' }),
    )
    expect(await within(dialog).findByRole('alert')).toBeVisible()
    expect(dialog).toBeVisible()
  })

  it('opens the linked tournament with entries titled above the list, outside tabs', async () => {
    renderArena('3x3', 'admin', [], tournament.id)
    expect(await screen.findByLabelText('Карточка турнира')).toBeVisible()
    expect(screen.getByText('Описание кубка')).toBeVisible()
    expect(screen.getByText('Заявки на участие в турнире')).toBeVisible()
    expect(
      screen.queryByRole('tab', { name: /Заявки/ }),
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    ).toBeVisible()
  })
})

function editableTournament(state: 'draft' | 'registration' = 'registration') {
  return {
    id: '00000000-0000-4000-8000-000000000057',
    title: 'Кубок исправлений',
    format: '3x3',
    state,
    version: 1,
    created_by: '00000000-0000-4000-8000-000000000001',
    starts_at: '2099-01-10T17:00:00.000Z',
    registration_closes_at: '2099-01-09T17:00:00.000Z',
    team_limit: 16,
    participant_limit: 48,
    registration_count: 3,
    reserve_slots: 0,
    registration_open: state === 'registration',
    registration_available: false,
    current_user_registered: false,
    current_user_can_cancel_registration: false,
    has_started_match: false,
    settings: { description: 'Описание', location: 'Город свободы' },
  }
}

describe('Murr Arena overview', () => {
  it('renders numbered entries with class, stats and MPI inside a 10-row scroll area', async () => {
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 'mpi-list',
              title: 'Кубок MPI',
              format: '3x3',
              state: 'registration',
              starts_at: '2027-01-10T17:00:00.000Z',
              registration_closes_at: '2027-01-09T17:00:00.000Z',
              team_limit: 16,
              participant_limit: 100,
              registration_count: 1,
              reserve_slots: 0,
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'pvp/tournament-entries') {
        return {
          items: Array.from({ length: 18 }, (_, index) => ({
            id: `entry-${index + 1}`,
            profile_id: `profile-${index + 1}`,
            character_name: index === 0 ? 'Mihula' : `Player-${index + 1}`,
            character_class: 'Оборотень',
            created_at: `2027-01-01T10:${String(index).padStart(2, '0')}:00.000Z`,
            pa: 101234567890 + index,
            pz: 202,
            bu: 303,
            hp: 404,
            bd: 505,
            mpi: 1111,
          })),
          nextCursor: null,
        }
      }
      if (route === 'catalog/classes') {
        return {
          classes: [{ id: 1, slug: 'werewolf', name: 'Оборотень' }],
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('3x3')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Участники · 1/ }),
    )
    const list = await screen.findByRole('region', {
      name: 'Прокручиваемый список: Заявки участников турнира',
    })
    expect(list).toHaveAttribute('data-viewport-rows', '10')
    expect(list).toHaveStyle({
      '--virtual-height': 'calc(10 * 36px + 9 * 8px + 24px)',
    })
    expect(list.querySelector('[data-sticky-list-header]')).toHaveClass(
      'sticky',
    )
    expect(list.querySelectorAll('ul > li')).toHaveLength(10)
    const nickname = await screen.findByText('Mihula')
    const row = nickname.closest('li')
    expect(row).not.toBeNull()
    const text = row?.textContent ?? ''
    expect(text.indexOf('1.')).toBeLessThan(text.indexOf('Mihula'))
    expect(text.indexOf('Mihula')).toBeLessThan(text.indexOf('101'))
    expect(row?.querySelector('strong')?.textContent).toBe('1 111')
    const header = list.querySelector('[data-sticky-list-header]')
    expect(header?.textContent).toContain('ПА')
    expect(header?.textContent).toContain('ПЗ')
    expect(header?.textContent).toContain('БУ')
    expect(header?.textContent).toContain('ХП')
    expect(header?.textContent).toContain('БД')
    expect(header?.textContent?.indexOf('БД')).toBeLessThan(
      header?.textContent?.indexOf('MPI') ?? -1,
    )
  })

  it('allows the first step to advance while the responsible manager list loads', async () => {
    let resolveManagers!: (value: {
      items: Array<{
        id: string
        nickname: string
        role: 'admin'
      }>
      currentProfileId: string
    }) => void
    api.mockImplementation((route) =>
      route === 'pvp/eligible-organizers'
        ? new Promise((resolve) => {
            resolveManagers = resolve
          })
        : Promise.resolve({ items: [], nextCursor: null }),
    )

    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    const next = screen.getByRole('button', { name: 'Далее' })
    expect(next).toBeEnabled()

    resolveManagers({
      items: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          nickname: 'Frost001',
          role: 'admin',
        },
      ],
      currentProfileId: '00000000-0000-4000-8000-000000000001',
    })
    await waitFor(() => expect(next).toBeEnabled())
  })

  it.each([
    ['member', '3x3'],
    ['officer', '3x3'],
    ['master', '3x3'],
    ['member', '6x6'],
    ['officer', '6x6'],
    ['master', '6x6'],
  ] as const)(
    '%s can view tournaments on %s without organizer access',
    async (role, format) => {
      renderArena(format, role)
      expect(
        await screen.findByRole('heading', {
          name: new RegExp(format.replace('x', '×')),
        }),
      ).toBeVisible()
      expect(api).toHaveBeenCalledWith(
        'pvp/tournaments',
        expect.objectContaining({ format }),
      )
      expect(api).not.toHaveBeenCalledWith(
        'pvp/tournament-create',
        expect.anything(),
      )
    },
  )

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
      expect(screen.queryByLabelText('Фильтр турниров')).not.toBeInTheDocument()
      expect(screen.queryByText('Мои матчи')).not.toBeInTheDocument()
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

  it('shows formation and responsible controls on the first step and review', async () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn<() => void>(),
    })
    api.mockImplementation(async (route) =>
      route === 'pvp/eligible-organizers'
        ? {
            items: [
              {
                id: '00000000-0000-4000-8000-000000000001',
                nickname: 'Frost001',
                role: 'admin',
              },
              {
                id: '00000000-0000-4000-8000-000000000002',
                nickname: 'Михула',
                role: 'officer',
              },
            ],
            currentProfileId: '00000000-0000-4000-8000-000000000001',
          }
        : { items: [], nextCursor: null },
    )
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )

    const formation = await screen.findByRole('combobox', {
      name: 'Формирование команд',
    })
    expect(formation).toHaveTextContent('Система MPI')
    const responsible = screen.getByRole('combobox', {
      name: 'Ответственный офицер',
    })
    await waitFor(() => expect(responsible).toHaveTextContent('Frost001'))

    fireEvent.click(formation)
    fireEvent.click(
      await screen.findByRole('option', { name: 'Вручную офицером' }),
    )
    fireEvent.click(responsible)
    fireEvent.click(await screen.findByRole('option', { name: /Михула/ }))
    fireEvent.click(
      within(
        screen.getByRole('navigation', { name: 'Шаги создания турнира' }),
      ).getByRole('button', { name: /Проверка/ }),
    )

    expect(await screen.findAllByText('Вручную офицером')).not.toHaveLength(0)
    expect(screen.getAllByText('Михула').length).toBeGreaterThan(0)
    expect(api).not.toHaveBeenCalledWith(
      'pvp/tournament-create',
      expect.anything(),
    )
  })

  it('creates a draft through three steps and previews the tournament without removed options', async () => {
    api.mockImplementation(async (route) =>
      route === 'pvp/eligible-organizers'
        ? {
            items: [
              {
                id: '00000000-0000-4000-8000-000000000001',
                nickname: 'Frost001',
                role: 'admin',
              },
            ],
            currentProfileId: '00000000-0000-4000-8000-000000000001',
          }
        : route === 'pvp/tournament-create'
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
    await fillCreateDates()
    expect(
      screen.queryByLabelText('Подтверждение участия'),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByLabelText('Запасные участники'),
    ).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Запасные места')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Условия допуска')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(await screen.findByText('ШАГ 02 / 03')).toBeVisible()
    expect(
      screen.getByRole('heading', { name: 'Участники и награды' }),
    ).toBeVisible()
    expect(screen.getByLabelText('С наградами')).toBeChecked()
    expect(screen.getByLabelText('Тип награды 1 место')).toHaveTextContent(
      'Юани',
    )
    expect(
      screen.getByLabelText('Получатель награды 1 место'),
    ).toHaveTextContent('Команде')
    expect(screen.getByLabelText('Сумма награды 1 место')).toHaveValue('')
    const capacity = screen.getByRole('region', {
      name: 'Вместимость турнира',
    })
    expect(within(capacity).getByText('48')).toBeVisible()
    expect(within(capacity).getByText('2')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Описание награды 1 место'), {
      target: { value: 'Приз победителю' },
    })
    fireEvent.change(screen.getByLabelText('Сумма награды 1 место'), {
      target: { value: '300000000' },
    })
    expect(
      screen.getByText((text) =>
        text.replace(/\s+/g, ' ').includes('300 млн юаней'),
      ),
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(await screen.findByText('ШАГ 03 / 03')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Проверка' })).toBeVisible()
    expect(api).not.toHaveBeenCalledWith(
      'pvp/tournament-create',
      expect.anything(),
    )
    expect(screen.getAllByText('Весенняя арена').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Создать турнир' }))
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'pvp/tournament-create',
        expect.objectContaining({
          format: '3x3',
          title: 'Весенняя арена',
          startsAt: expect.stringMatching(/T17:00:00\.000Z$/),
          rewards: [
            {
              place: 1,
              description: 'Приз победителю',
              kind: 'currency',
              quantity: 300000000,
              distribution: 'team',
            },
          ],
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

  it('creates with the organizer as responsible when the manager list is unavailable', async () => {
    api.mockImplementation(async (route) => {
      if (route === 'pvp/eligible-organizers') {
        return await new Promise(() => {})
      }
      return route === 'pvp/tournament-create'
        ? { id: 'tournament-default-organizer' }
        : { items: [], nextCursor: null }
    })
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    fireEvent.change(screen.getByLabelText('Название турнира'), {
      target: { value: 'Арена с ответственным по умолчанию' },
    })
    await fillCreateDates()
    expect(screen.getByRole('button', { name: 'Далее' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByLabelText('С наградами'))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Создать турнир' }))
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'pvp/tournament-create',
        expect.objectContaining({
          title: 'Арена с ответственным по умолчанию',
        }),
      ),
    )
    const createCall = api.mock.calls.find(
      ([route]) => route === 'pvp/tournament-create',
    )
    expect(createCall?.[1]).not.toHaveProperty('responsibleProfileId')
  })

  it('returns to the first step to show required errors before creation', async () => {
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByLabelText('С наградами'))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Создать турнир' }))
    expect(
      await screen.findByRole('heading', { name: 'Основное' }),
    ).toBeVisible()
    expect(screen.getByLabelText('Название турнира')).toBeRequired()
    expect(api).not.toHaveBeenCalledWith(
      'pvp/tournament-create',
      expect.anything(),
    )
  })

  it('rejects past tournament dates before sending a create request', async () => {
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    expect(
      await screen.findAllByText('Frost001 · администратор'),
    ).not.toHaveLength(0)
    fireEvent.change(screen.getByLabelText('Название турнира'), {
      target: { value: 'Турнир с прошедшими датами' },
    })
    await fillCreateDatesInPast()
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByLabelText('С наградами'))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Создать турнир' }))

    expect(api).not.toHaveBeenCalledWith(
      'pvp/tournament-create',
      expect.anything(),
    )
    expect(
      await screen.findByText(
        'Дата и время начала и регистрации должны быть в будущем.',
      ),
    ).toBeVisible()
  })

  it('rejects past Moscow dates in the create form schema', () => {
    const result = arenaCreateFormSchema.safeParse({
      format: '3x3',
      title: 'Турнир',
      description: '',
      location: '',
      teamLimit: 16,
      participantLimit: 50,
      startsAt: '2026-11-01T20:00',
      registrationClosesAt: '2026-11-01T19:00',
      teamFormation: 'mpi',
      responsibleProfileId: '00000000-0000-4000-8000-000000000001',
    })

    expect(result).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({
            path: ['startsAt'],
            message: 'must_be_future',
          }),
          expect.objectContaining({
            path: ['registrationClosesAt'],
            message: 'must_be_future',
          }),
        ]),
      },
    })
  })

  it('uses the 6x6 format defaults in the participants and rewards step', async () => {
    renderArena('6x6', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(
      await screen.findByRole('heading', { name: 'Участники и награды' }),
    ).toBeVisible()
    expect(screen.getByLabelText('Максимум участников')).toHaveValue(100)
    const capacity = screen.getByRole('region', {
      name: 'Вместимость турнира',
    })
    expect(within(capacity).getByText('16')).toBeVisible()
    expect(within(capacity).getByText('6')).toBeVisible()
    expect(within(capacity).getByText('96')).toBeVisible()
    expect(within(capacity).getByText('4')).toBeVisible()
    fireEvent.click(
      screen.getByRole('button', { name: 'Уменьшить максимум команд' }),
    )
    await waitFor(() => expect(within(capacity).getByText('90')).toBeVisible())
    expect(within(capacity).getByText('10')).toBeVisible()
  })

  it('requires at least one complete reward card when rewards are enabled', async () => {
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    fireEvent.change(screen.getByLabelText('Название турнира'), {
      target: { value: 'Турнир с призом' },
    })
    expect(screen.getByRole('button', { name: /Скрыть форму/ })).toBeEnabled()
    await fillCreateDates()
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(
      await screen.findByRole('heading', { name: 'Участники и награды' }),
    ).toBeVisible()
    expect(api).not.toHaveBeenCalledWith(
      'pvp/tournament-create',
      expect.anything(),
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Заполните хотя бы одну награду',
    )

    fireEvent.change(screen.getByLabelText('Описание награды 1 место'), {
      target: { value: 'Награда без суммы' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Заполните хотя бы одну награду',
    )
    expect(
      await screen.findByRole('heading', { name: 'Участники и награды' }),
    ).toBeVisible()
    expect(api).not.toHaveBeenCalledWith(
      'pvp/tournament-create',
      expect.anything(),
    )
  })

  it('rejects a partially configured extra reward card instead of dropping it', async () => {
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    fireEvent.change(screen.getByLabelText('Название турнира'), {
      target: { value: 'Турнир с частичным призом' },
    })
    await fillCreateDates()
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.change(screen.getByLabelText('Описание награды 1 место'), {
      target: { value: 'Полный приз' },
    })
    fireEvent.change(screen.getByLabelText('Сумма награды 1 место'), {
      target: { value: '100' },
    })
    fireEvent.change(screen.getByLabelText('Тип награды 2 место'), {
      target: { value: 'item' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Заполните хотя бы одну награду полностью',
    )
    expect(api).not.toHaveBeenCalledWith(
      'pvp/tournament-create',
      expect.anything(),
    )
  })

  it('creates a tournament without a reward plan when rewards are disabled', async () => {
    api.mockImplementation(async (route) =>
      route === 'pvp/eligible-organizers'
        ? {
            items: [
              {
                id: '00000000-0000-4000-8000-000000000001',
                nickname: 'Frost001',
                role: 'admin',
              },
            ],
            currentProfileId: '00000000-0000-4000-8000-000000000001',
          }
        : route === 'pvp/tournament-create'
          ? { id: 'tournament-no-reward' }
          : { items: [], nextCursor: null },
    )
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /создать турнир/i }),
    )
    fireEvent.change(screen.getByLabelText('Название турнира'), {
      target: { value: 'Турнир без награды' },
    })
    await fillCreateDates()
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByLabelText('С наградами'))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Создать турнир' }))
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'pvp/tournament-create',
        expect.objectContaining({ rewards: [] }),
      ),
    )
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
              current_user_registered: true,
              current_user_can_cancel_registration: true,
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
          current_user_registered: true,
          current_user_can_cancel_registration: true,
          has_started_match: false,
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('6x6')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    await waitFor(() =>
      expect(
        screen.getAllByRole('heading', { name: 'Кубок клана' }),
      ).toHaveLength(1),
    )
    expect(
      screen.queryByRole('button', { name: /^Открыть турнир:/ }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Мест участников')).not.toBeInTheDocument()
    expect(screen.getAllByRole('tab')).toHaveLength(2)
    expect(
      screen.getByRole('region', { name: 'Заявки участников турнира' }),
    ).toBeVisible()
    expect(screen.getByText('Заявки на участие в турнире')).toBeVisible()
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
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole('button', { name: 'Отменить регистрацию' }),
    )
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith('pvp/cancel-registration', {
        tournamentId: 't-1',
      }),
    )
  })

  it('shows restored tournament tabs and the live bracket for organizers', async () => {
    let matchStatus = 'running'
    let teamAWins = 1
    let roundCount = 1
    api.mockImplementation(async (route) => {
      if (route === 'pvp/match-round') {
        matchStatus = 'approved'
        teamAWins = 2
        roundCount = 2
        return { matchComplete: true, winnerTeamId: 'team-a' }
      }
      if (route === 'pvp/tournament-complete') {
        return { completed: true }
      }
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 't-score',
              title: 'Кубок счёта',
              format: '3x3',
              state: 'running',
              starts_at: '2027-01-10T17:00:00.000Z',
              registration_closes_at: '2027-01-09T17:00:00.000Z',
              team_limit: 4,
              participant_limit: 12,
              reserve_slots: 0,
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'pvp/tournament') {
        return {
          id: 't-score',
          title: 'Кубок счёта',
          format: '3x3',
          state: 'running',
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 4,
          participant_limit: 12,
          reserve_slots: 0,
          settings: {
            rewards: [
              {
                place: 1,
                kind: 'currency',
                quantity: 5000000,
                distribution: 'team',
                description: 'Кубок',
              },
              {
                place: 2,
                kind: 'item',
                quantity: 3,
                distribution: 'per_player',
                description: 'Медаль',
              },
              {
                place: 3,
                kind: 'resource',
                quantity: 10,
                distribution: 'team',
                description: 'Сундук',
              },
            ],
          },
          has_started_match: true,
        }
      }
      if (route === 'pvp/tournament-teams') {
        return {
          items: [
            {
              id: 'team-a',
              name: 'Команда A',
              status: 'locked',
              main_member_count: 3,
              mpi_total: 4000,
              members: [
                {
                  profile_id: 'p-a1',
                  character_name: 'Raven',
                  character_class: 'Оборотень',
                  mpi: 1650,
                },
                {
                  profile_id: 'p-a2',
                  character_name: 'Storm',
                  character_class: 'Шаман',
                  mpi: 1100,
                },
                {
                  profile_id: 'p-a3',
                  character_name: 'Moon',
                  character_class: 'Лучник',
                  mpi: 1250,
                },
              ],
            },
            {
              id: 'team-b',
              name: 'Команда B',
              status: 'locked',
              main_member_count: 3,
              mpi_total: 3920,
              members: [
                {
                  profile_id: 'p-b1',
                  character_name: 'Astra',
                  character_class: 'Маг',
                  mpi: 1520,
                },
                {
                  profile_id: 'p-b2',
                  character_name: 'Ice',
                  character_class: 'Маг',
                  mpi: 950,
                },
                {
                  profile_id: 'p-b3',
                  character_name: 'Frost',
                  character_class: 'Друид',
                  mpi: 1450,
                },
              ],
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'catalog/classes') {
        return {
          classes: [
            { id: 1, slug: 'werewolf', name: 'Оборотень' },
            { id: 2, slug: 'shaman', name: 'Шаман' },
            { id: 3, slug: 'archer', name: 'Лучник' },
          ],
        }
      }
      if (route === 'pvp/tournament-matches') {
        return {
          items: [
            {
              id: 'match-1',
              stage: 'elimination',
              round_no: 1,
              match_no: 1,
              team_a_id: 'team-a',
              team_b_id: 'team-b',
              winner_team_id: matchStatus === 'approved' ? 'team-a' : null,
              status: matchStatus,
              best_of: 3,
              team_a_wins: teamAWins,
              team_b_wins: 0,
              round_count: roundCount,
              started_at: '2027-01-10T17:00:00.000Z',
            },
          ],
          nextCursor: null,
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('3x3')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    expect(
      await screen.findByRole('heading', { name: 'Турнирная сетка' }),
    ).toBeVisible()
    expect(screen.getAllByText('Команда A').length).toBeGreaterThan(0)
    expect(
      screen.getByRole('button', { name: 'Добавить победу: Команда A' }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', { name: 'Уменьшить счёт: Команда A' }),
    ).toBeEnabled()
    expect(screen.getAllByRole('tab')).toHaveLength(2)
    expect(screen.getByRole('tab', { name: /Матчи/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByText('Raven')).toBeVisible()
    expect(screen.queryByText('Raven · Оборотень')).not.toBeInTheDocument()
    expect(screen.getByText(/Разница MPI:/)).toBeVisible()
    expect(screen.queryByText(/судья/i)).not.toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', { name: 'Добавить победу: Команда A' }),
    )
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith('pvp/match-round', {
        matchId: 'match-1',
        roundNo: 2,
        result: 'win',
        winnerTeamId: 'team-a',
        comment: null,
      }),
    )
    const podium = screen.getByRole('complementary', {
      name: 'Призовые места турнира',
    })
    expect(await within(podium).findByText('1 место')).toBeVisible()
    expect(within(podium).getByText('2 место')).toBeVisible()
    expect(within(podium).getByText('3 место')).toBeVisible()
    expect(within(podium).getByText('Команда A')).toBeVisible()
    expect(within(podium).getByText('Raven')).toBeVisible()
    expect(within(podium).getByText(/Кубок/)).toBeVisible()
    expect(within(podium).getByText(/Медаль/)).toBeVisible()
    expect(within(podium).getByText(/Сундук/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Завершить турнир' }))
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith('pvp/tournament-complete', {
        tournamentId: 't-score',
      }),
    )
  })

  it('keeps a manually selected tab when the tournament state refreshes', async () => {
    let completed = false
    let resolveCompletedTournament!: (value: unknown) => void
    let detailCalls = 0
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 't-tab-state',
              title: 'Кубок вкладок',
              format: '3x3',
              state: 'running',
              starts_at: '2027-01-10T17:00:00.000Z',
              registration_closes_at: '2027-01-09T17:00:00.000Z',
              team_limit: 4,
              participant_limit: 12,
              reserve_slots: 0,
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'pvp/tournament') {
        detailCalls += 1
        if (completed && detailCalls > 1) {
          return new Promise((resolve) => {
            resolveCompletedTournament = resolve
          })
        }
        return {
          id: 't-tab-state',
          title: 'Кубок вкладок',
          format: '3x3',
          state: completed ? 'completed' : 'running',
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 4,
          participant_limit: 12,
          reserve_slots: 0,
          settings: {},
          has_started_match: true,
        }
      }
      if (route === 'pvp/tournament-teams') {
        return { items: [], nextCursor: null }
      }
      if (route === 'pvp/tournament-matches') {
        return {
          items: [
            {
              id: 'match-tab-state',
              stage: 'elimination',
              round_no: 1,
              match_no: 1,
              team_a_id: 'team-a',
              team_b_id: 'team-b',
              winner_team_id: 'team-a',
              status: 'approved',
              best_of: 3,
              team_a_wins: 2,
              team_b_wins: 0,
              round_count: 2,
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'pvp/tournament-complete') {
        completed = true
        return { completed: true }
      }
      if (route === 'pvp/tournament-rewards') {
        return { items: [], nextCursor: null }
      }
      return { items: [], nextCursor: null }
    })

    renderArena('3x3')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Завершить турнир' }),
    )
    await waitFor(() => expect(detailCalls).toBeGreaterThan(1))
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Команды/ }), {
      button: 0,
      ctrlKey: false,
    })
    expect(screen.getByRole('tab', { name: /Команды/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    resolveCompletedTournament({
      id: 't-tab-state',
      title: 'Кубок вкладок',
      format: '3x3',
      state: 'completed',
      starts_at: '2027-01-10T17:00:00.000Z',
      registration_closes_at: '2027-01-09T17:00:00.000Z',
      team_limit: 4,
      participant_limit: 12,
      reserve_slots: 0,
      settings: {},
      has_started_match: true,
    })
    expect(
      await screen.findByRole('heading', { name: 'Награды' }),
    ).toBeVisible()
  })

  it('requires confirmation to delete a pre-start tournament', async () => {
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 't-delete',
              title: 'Кубок удаления',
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
          id: 't-delete',
          title: 'Кубок удаления',
          format: '3x3',
          state: 'registration',
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 16,
          participant_limit: 48,
          reserve_slots: 0,
          current_user_registered: false,
          has_started_match: false,
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Удалить турнир' }),
    )
    expect(await screen.findByRole('alertdialog')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(api).not.toHaveBeenCalledWith(
      'pvp/tournament-delete',
      expect.anything(),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Удалить турнир' }))
    fireEvent.click(
      await screen
        .findByRole('alertdialog')
        .then((dialog) =>
          within(dialog).getByRole('button', { name: 'Удалить турнир' }),
        ),
    )
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith('pvp/tournament-delete', {
        tournamentId: 't-delete',
      }),
    )
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('does not offer tournament deletion after a match has started', async () => {
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 't-started',
              title: 'Идёт матч',
              format: '3x3',
              state: 'cancelled',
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
          id: 't-started',
          title: 'Идёт матч',
          format: '3x3',
          state: 'cancelled',
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 16,
          participant_limit: 48,
          reserve_slots: 0,
          current_user_registered: false,
          has_started_match: true,
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    await screen.findAllByRole('heading', { name: 'Идёт матч', level: 2 })
    expect(
      screen.queryByRole('button', { name: 'Удалить турнир' }),
    ).not.toBeInTheDocument()
  })

  it('allows tournament deletion after its scheduled start without a recorded match', async () => {
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 't-past-start',
              title: 'Уже начался',
              format: '3x3',
              state: 'running',
              starts_at: '2020-01-10T17:00:00.000Z',
              registration_closes_at: '2020-01-09T17:00:00.000Z',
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
          id: 't-past-start',
          title: 'Уже начался',
          format: '3x3',
          state: 'running',
          starts_at: '2020-01-10T17:00:00.000Z',
          registration_closes_at: '2020-01-09T17:00:00.000Z',
          team_limit: 16,
          participant_limit: 48,
          reserve_slots: 0,
          current_user_registered: false,
          has_started_match: false,
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    await screen.findAllByRole('heading', { name: 'Уже начался', level: 2 })
    await screen.findByText(/обычное событие клана для турнира не создаётся/i)
    expect(screen.getByRole('button', { name: 'Удалить турнир' })).toBeVisible()
  })

  it('lets the organizer edit a draft and shows the full trophy in the preview', async () => {
    api.mockImplementation(async (route) => {
      if (route === 'pvp/eligible-organizers') {
        return {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000001',
              nickname: 'Frost001',
              role: 'admin',
            },
          ],
          currentProfileId: '00000000-0000-4000-8000-000000000001',
        }
      }
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000001',
              title: 'Черновик кубка',
              format: '3x3',
              state: 'draft',
              version: 1,
              starts_at: '2027-01-10T17:00:00.000Z',
              registration_closes_at: '2027-01-09T17:00:00.000Z',
              team_limit: 16,
              participant_limit: 48,
              reserve_slots: 0,
              settings: {
                description: 'Описание',
                location: 'Город свободы',
              },
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'pvp/tournament') {
        return {
          id: '00000000-0000-4000-8000-000000000001',
          created_by: '00000000-0000-4000-8000-000000000001',
          title: 'Черновик кубка',
          format: '3x3',
          state: 'draft',
          version: 1,
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 16,
          participant_limit: 48,
          reserve_slots: 0,
          settings: {
            description: 'Описание',
            location: 'Город свободы',
          },
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Редактировать турнир' }),
    )
    expect(
      await screen.findByRole('form', { name: 'Редактирование турнира' }),
    ).toBeVisible()
    expect(screen.getByLabelText('Название турнира')).toHaveValue(
      'Черновик кубка',
    )
    fireEvent.click(
      within(
        screen.getByRole('navigation', {
          name: 'Шаги редактирования турнира',
        }),
      ).getByRole('button', { name: /Участники и награды/ }),
    )
    expect(screen.getByLabelText('Максимум участников')).toHaveValue(48)
    expect(screen.getByLabelText('С наградами')).toBeChecked()
    expect(screen.getByLabelText('Описание награды 1 место')).toHaveValue('')
    expect(screen.getByLabelText('Сумма награды 1 место')).toHaveValue('')
    const trophy = screen
      .getByRole('complementary', {
        name: 'Предпросмотр турнира',
      })
      .querySelector('img')
    expect(trophy).toHaveClass('object-contain')
    fireEvent.click(screen.getByRole('button', { name: /Основное/ }))
    fireEvent.change(screen.getByLabelText('Название турнира'), {
      target: { value: 'Исправленное название' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'pvp/tournament-update',
        expect.objectContaining({
          tournamentId: '00000000-0000-4000-8000-000000000001',
          expectedVersion: 1,
          title: 'Исправленное название',
          participantLimit: 48,
        }),
      ),
    )
    expect(api).toHaveBeenCalledWith(
      'pvp/tournament-update',
      expect.not.objectContaining({ rewards: expect.anything() }),
    )
  })

  it('opens an active tournament directly in the edit form from its card', async () => {
    const tournament = editableTournament('registration')
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return { items: [tournament], nextCursor: null }
      }
      if (route === 'pvp/tournament') {
        return tournament
      }
      return { items: [], nextCursor: null }
    })

    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Редактировать' }),
    )

    expect(
      await screen.findByRole('form', { name: 'Редактирование турнира' }),
    ).toBeVisible()
    expect(screen.getByLabelText('Название турнира')).toHaveValue(
      'Кубок исправлений',
    )
    fireEvent.click(screen.getByRole('button', { name: /Участники и награды/ }))
    expect(screen.getByLabelText('Максимум команд')).toHaveValue(16)
    expect(screen.getByLabelText('Максимум участников')).toHaveValue(48)
  })

  it('does not offer tournament editing after registration closes', async () => {
    const tournament = {
      ...editableTournament('registration'),
      registration_closes_at: '2020-01-09T17:00:00.000Z',
      registration_open: false,
    }
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return { items: [tournament], nextCursor: null }
      }
      if (route === 'pvp/tournament') {
        return tournament
      }
      return { items: [], nextCursor: null }
    })

    renderArena('3x3', 'admin')
    await screen.findByRole('button', { name: /^Открыть турнир:/ })
    expect(
      screen.queryByRole('button', { name: 'Редактировать' }),
    ).not.toBeInTheDocument()
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    await screen.findByRole('heading', { name: 'Кубок исправлений', level: 2 })
    expect(
      screen.queryByRole('button', { name: 'Редактировать турнир' }),
    ).not.toBeInTheDocument()
  })

  it('rechecks registration state before opening an edit form from stale card data', async () => {
    const listTournament = editableTournament('registration')
    const detailTournament = {
      ...listTournament,
      registration_closes_at: '2020-01-09T17:00:00.000Z',
      registration_open: false,
    }
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return { items: [listTournament], nextCursor: null }
      }
      if (route === 'pvp/tournament') {
        return detailTournament
      }
      return { items: [], nextCursor: null }
    })

    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Редактировать' }),
    )

    await screen.findByRole('heading', { name: 'Кубок исправлений', level: 2 })
    expect(
      screen.queryByRole('form', { name: 'Редактирование турнира' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Редактировать турнир' }),
    ).not.toBeInTheDocument()
  })

  it('shows registration limit rejection beside the participant and team fields', async () => {
    const tournament = editableTournament('registration')
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments' || route === 'pvp/tournament-teams') {
        return { items: [tournament], nextCursor: null }
      }
      if (route === 'pvp/tournament') {
        return tournament
      }
      if (route === 'pvp/tournament-update') {
        throw new AppError('validation_failed', {
          participantLimit: 'below_registrations:3',
          teamLimit: 'below_teams:2',
        })
      }
      return { items: [], nextCursor: null }
    })

    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Редактировать' }),
    )
    await screen.findByRole('form', { name: 'Редактирование турнира' })
    fireEvent.click(screen.getByRole('button', { name: /Участники и награды/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))

    expect(
      await screen.findByText(
        'Зарегистрировано участников: 3. Укажите лимит не ниже этого числа.',
      ),
    ).toBeVisible()
    expect(
      screen.getByText('Создано команд: 2. Укажите лимит не ниже этого числа.'),
    ).toBeVisible()
    expect(screen.getByLabelText('Максимум участников')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    expect(screen.getByLabelText('Максимум команд')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
  })

  it('hides the prize plan when viewing tournament details', async () => {
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 'draft-rewards',
              title: 'Кубок клана',
              format: '3x3',
              state: 'draft',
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
          id: 'draft-rewards',
          title: 'Кубок клана',
          format: '3x3',
          state: 'draft',
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 16,
          participant_limit: 48,
          reserve_slots: 0,
          settings: {
            rewards: [
              {
                place: 1,
                description: 'Золотой приз',
                kind: 'currency',
                quantity: 250000,
                distribution: 'per_player',
              },
            ],
          },
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )

    await screen.findByText('Кубок клана')
    expect(
      screen.queryByRole('heading', { name: 'План наград' }),
    ).not.toBeInTheDocument()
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
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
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

  it('requires 12 applications before forming 6x6 MPI teams', async () => {
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 't-minimum',
              title: 'Кубок 6×6',
              format: '6x6',
              state: 'team_formation',
              starts_at: '2027-01-10T17:00:00.000Z',
              registration_closes_at: '2027-01-09T17:00:00.000Z',
              team_limit: 4,
              participant_limit: 24,
              reserve_slots: 0,
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'pvp/tournament') {
        return {
          id: 't-minimum',
          title: 'Кубок 6×6',
          format: '6x6',
          state: 'team_formation',
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 4,
          participant_limit: 24,
          registration_count: 11,
          has_started_match: false,
          settings: {},
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('6x6', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    const formButton = await screen.findByRole('button', {
      name: 'Сформировать команды',
    })
    expect(formButton).toBeDisabled()
    expect(screen.getByText('Нужно минимум 12 заявок для 6×6.')).toBeVisible()
    expect(api).not.toHaveBeenCalledWith(
      'pvp/balance-commit',
      expect.anything(),
    )
  })

  it('forms MPI teams with one request and no preview assignments', async () => {
    let formed = false
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 't-auto',
              title: 'Кубок 6×6',
              format: '6x6',
              state: 'team_formation',
              starts_at: '2027-01-10T17:00:00.000Z',
              registration_closes_at: '2027-01-09T17:00:00.000Z',
              team_limit: 4,
              participant_limit: 24,
              reserve_slots: 0,
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'pvp/tournament') {
        return {
          id: 't-auto',
          title: 'Кубок 6×6',
          format: '6x6',
          state: 'team_formation',
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 4,
          participant_limit: 24,
          registration_count: 12,
          has_started_match: false,
          settings: {},
        }
      }
      if (route === 'pvp/balance-commit') {
        formed = true
        return {
          teamsCreated: 2,
          freePlayerCount: 0,
          incompleteMpiCount: 0,
        }
      }
      if (route === 'pvp/tournament-teams') {
        return {
          items: formed
            ? [
                { id: 'team-1', name: 'Команда 1', status: 'open' },
                { id: 'team-2', name: 'Команда 2', status: 'open' },
              ]
            : [],
          nextCursor: null,
        }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('6x6', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    const formTeams = await screen.findByRole('button', {
      name: 'Сформировать команды',
    })
    expect(formTeams).toHaveClass('w-fit')
    expect(
      screen.queryByRole('button', { name: 'Предпросмотр расписания' }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('combobox', { name: 'Система турнира' }),
    ).toHaveClass('w-fit')
    expect(
      screen.getByRole('button', { name: 'Опубликовать расписание' }),
    ).toHaveClass('w-fit')
    fireEvent.click(formTeams)
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith('pvp/balance-commit', {
        tournamentId: 't-auto',
      }),
    )
    expect(await screen.findByText('Команда 1', { exact: true })).toBeVisible()
    expect(
      screen.getByText('Сформировано команд: 2. Свободных заявок: 0.'),
    ).toBeVisible()
    expect(api).not.toHaveBeenCalledWith(
      'pvp/balance-preview',
      expect.anything(),
    )
  })

  it('lets an organizer assign registered players manually and save complete teams', async () => {
    const players = Array.from({ length: 6 }, (_, index) => ({
      profile_id: `player-${index + 1}`,
      nickname: `Игрок ${index + 1}`,
    }))
    api.mockImplementation(async (route) => {
      if (route === 'pvp/tournaments') {
        return {
          items: [
            {
              id: 't-manual',
              title: 'Ручной кубок',
              format: '3x3',
              state: 'team_formation',
              starts_at: '2027-01-10T17:00:00.000Z',
              registration_closes_at: '2027-01-09T17:00:00.000Z',
              team_limit: 4,
              participant_limit: 12,
              reserve_slots: 0,
            },
          ],
          nextCursor: null,
        }
      }
      if (route === 'pvp/tournament') {
        return {
          id: 't-manual',
          title: 'Ручной кубок',
          format: '3x3',
          state: 'team_formation',
          starts_at: '2027-01-10T17:00:00.000Z',
          registration_closes_at: '2027-01-09T17:00:00.000Z',
          team_limit: 4,
          participant_limit: 12,
          reserve_slots: 0,
          settings: { teamFormation: 'manual' },
        }
      }
      if (route === 'pvp/tournament-entries') {
        return { items: players, nextCursor: null }
      }
      if (route === 'pvp/balance-commit') {
        return { teamsCreated: 2 }
      }
      return { items: [], nextCursor: null }
    })
    renderArena('3x3', 'admin')
    fireEvent.click(
      await screen.findByRole('button', { name: /^Открыть турнир:/ }),
    )
    expect(
      await screen.findByText('Распределение игроков вручную'),
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Сохранить составы команд' }),
    ).toBeDisabled()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn<() => void>(),
    })

    async function selectOption(label: string, option: string) {
      fireEvent.click(screen.getByRole('combobox', { name: label }))
      fireEvent.click(await screen.findByRole('option', { name: option }))
    }
    await selectOption('Команда игрока player-1', 'Команда 1')
    await selectOption('Роль игрока player-1', 'Капитан')
    await selectOption('Команда игрока player-2', 'Команда 1')
    await selectOption('Команда игрока player-3', 'Команда 1')
    await selectOption('Команда игрока player-4', 'Команда 2')
    await selectOption('Роль игрока player-4', 'Капитан')
    await selectOption('Команда игрока player-5', 'Команда 2')
    await selectOption('Команда игрока player-6', 'Команда 2')
    const save = screen.getByRole('button', {
      name: 'Сохранить составы команд',
    })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'pvp/balance-commit',
        expect.objectContaining({
          tournamentId: 't-manual',
          assignments: expect.arrayContaining([
            { profileId: 'player-1', teamNo: 1, position: 'captain' },
            { profileId: 'player-2', teamNo: 1, position: 'player' },
            { profileId: 'player-3', teamNo: 1, position: 'player' },
            { profileId: 'player-4', teamNo: 2, position: 'captain' },
            { profileId: 'player-5', teamNo: 2, position: 'player' },
            { profileId: 'player-6', teamNo: 2, position: 'player' },
          ]),
        }),
      ),
    )
  })

  it('does not show organizer controls to members', async () => {
    renderArena('6x6', 'member')
    expect(
      await screen.findByRole('heading', { name: /Турниры 6×6/ }),
    ).toBeVisible()
    expect(screen.queryByText('Организатору')).not.toBeInTheDocument()
  })
})
