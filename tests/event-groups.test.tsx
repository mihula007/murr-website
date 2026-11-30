import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import type { EventDetails, EventParticipant } from '@contracts/events'
import type {
  EventGroup,
  GroupTemplateCatalogResponse,
} from '@contracts/groups'
import { finalPosition } from '@/features/events/groups/event-groups'
import { AppError } from '@/lib/errors'
import { renderApp } from './support/render-app'

const callApi = vi.hoisted(() =>
  vi.fn<(route: string, body?: unknown) => Promise<unknown>>(),
)
const toast = vi.hoisted(() => vi.fn<(message: string) => void>())
const sessionUserId = vi.hoisted(() => ({ current: null as string | null }))

// jsdom не вычисляет высоту прокручиваемой области из CSS-классов; задаём
// размеры, чтобы TanStack Virtual мог отрисовать видимые строки.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 600,
  })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 800,
  })
  HTMLElement.prototype.scrollIntoView = vi.fn<HTMLElement['scrollIntoView']>()
})

afterAll(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

vi.mock('@/components/ui/toaster', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  toast,
}))
vi.mock('@/lib/supabase/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callApi,
}))
vi.mock('@/features/auth/session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSession: () =>
    sessionUserId.current
      ? {
          status: 'signedIn',
          session: { user: { id: sessionUserId.current } },
        }
      : { status: 'unavailable', session: null },
}))

const EVENT_ID = '33333333-3333-4333-8333-333333333333'
const GROUP_ID = '55555555-5555-4555-8555-555555555555'
const ANNA = '66666666-6666-4666-8666-666666666661'
const BORIS = '66666666-6666-4666-8666-666666666662'
const CAROL = '66666666-6666-4666-8666-666666666663'
const CLASS_CATALOG = {
  classes: [
    { id: 7, slug: 'mage', name: 'Маг' },
    { id: 8, slug: 'warrior', name: 'Воин' },
  ],
}

const ANNA_ROSTER = {
  id: ANNA,
  gameNickname: 'Анна',
  classId: 7,
  className: 'Маг',
  avatarUrl: null,
  role: 'member' as const,
  pa: 125,
  pz: 80,
  bu: null,
  hp: 1000,
  bd: 25,
}

function person(
  id: string,
  gameNickname: string,
  extra: Partial<EventParticipant> = {},
): EventParticipant {
  return {
    id,
    gameNickname,
    classId: 7,
    className: 'Маг',
    avatarUrl: null,
    answer: 'yes',
    status: null,
    ...extra,
  }
}

function details(extra: Partial<EventDetails> = {}): EventDetails {
  return {
    id: EVENT_ID,
    title: 'Рейд',
    type: 'pve',
    description: 'Собираемся у портала',
    startsAt: '2026-11-14T17:00:00.000Z',
    dateMsk: '2026-11-14',
    timeMsk: '20:00',
    recurring: false,
    createdBy: { gameNickname: 'Офицер' },
    closedAt: null,
    counts: { yes: 1, maybe: 0, no: 0 },
    myAnswer: null,
    canAnswer: true,
    canManage: false,
    participants: [
      person(ANNA, 'Анна'),
      person(BORIS, 'Борис', { answer: null }),
    ],
    participantsTruncated: false,
    groups: [],
    canManageGroups: false,
    canClose: false,
    ...extra,
  }
}

const group = (
  members: EventGroup['members'] = [],
  extra: Partial<EventGroup> = {},
): EventGroup => ({
  id: GROUP_ID,
  name: 'Пати 1',
  isLocked: false,
  members,
  ...extra,
})

function respond(routes: Record<string, (body: unknown) => unknown>) {
  callApi.mockImplementation((route, body) => {
    const handler =
      routes[route] ??
      (route === 'catalog/classes'
        ? () => CLASS_CATALOG
        : route === 'groups/pool-page'
          ? (input: unknown) => {
              const event = routes['events/get']?.({
                id: EVENT_ID,
              }) as EventDetails
              const request = input as { tab: string; classIds?: number[] }
              const free = event.participants.filter(
                (person) =>
                  !event.groups.some((item) =>
                    item.members.some((member) => member.userId === person.id),
                  ),
              )
              const counts = {
                yes: free.filter((item) => item.answer === 'yes').length,
                no: free.filter((item) => item.answer === 'no').length,
                maybe: free.filter((item) => item.answer === 'maybe').length,
                none: free.filter((item) => item.answer === null).length,
              }
              return {
                items: free
                  .filter((item) =>
                    request.tab === 'none'
                      ? item.answer === null
                      : item.answer === request.tab,
                  )
                  .filter(
                    (item) =>
                      !request.classIds?.length ||
                      request.classIds.includes(item.classId),
                  ),
                counts,
                nextCursor: null,
              }
            }
          : undefined)
    if (!handler) {
      return Promise.reject(new AppError('not_found'))
    }
    try {
      return Promise.resolve(handler(body))
    } catch (error) {
      return Promise.reject(error)
    }
  })
}

const manager = (extra: Partial<EventDetails> = {}) =>
  details({ canManageGroups: true, canClose: true, ...extra })

beforeEach(() => {
  callApi.mockReset()
  toast.mockReset()
  sessionUserId.current = null
})

describe('event groups: reading (GRP-01, GRP-16)', () => {
  it('offers one separate-to-each-group broadcast with confirmation and cancellation', async () => {
    const first = group([{ userId: ANNA, isLeader: false }])
    const second = {
      ...group([{ userId: BORIS, isLeader: false }]),
      id: '55555555-5555-4555-8555-555555555556',
      name: 'Пати 2',
    }
    respond({
      'events/get': () => details({ groups: [first, second] }),
      'broadcasts/groups-preview': () => ({
        eventId: EVENT_ID,
        groups: [first, second].map((item) => ({
          id: item.id,
          name: item.name,
          recipients: {
            telegram: { configured: true, count: 1 },
            vk: { configured: true, count: 0 },
            max: { configured: true, count: 1 },
          },
        })),
      }),
    })
    await renderApp({
      role: 'officer',
      officerPermissions: ['broadcasts.send', 'events.view_full_roster'],
      path: `/events/${EVENT_ID}`,
    })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Разослать всем группам' }),
    )
    expect(await screen.findByText('Пати 1')).toBeInTheDocument()
    expect(screen.getByText('Пати 2')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('dialog').textContent).toContain('Telegram: 1'),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    await waitFor(() =>
      expect(callApi).not.toHaveBeenCalledWith(
        'broadcasts/groups-send',
        expect.anything(),
      ),
    )
  })

  it('sends once after confirmation and shows every group result', async () => {
    const first = group([{ userId: ANNA, isLeader: false }])
    const second = {
      ...group([{ userId: BORIS, isLeader: false }]),
      id: '55555555-5555-4555-8555-555555555556',
      name: 'Пати 2',
    }
    respond({
      'events/get': () => details({ groups: [first, second] }),
      'broadcasts/groups-preview': () => ({
        eventId: EVENT_ID,
        groups: [first, second].map((item) => ({
          id: item.id,
          name: item.name,
          recipients: {
            telegram: { configured: true, count: 1 },
            vk: { configured: true, count: 0 },
            max: { configured: true, count: 0 },
          },
        })),
      }),
      'broadcasts/groups-send': () => ({
        groups: [first, second].map((item) => ({
          id: item.id,
          name: item.name,
          status: 'sent',
          channels: { telegram: { recipients: 1, sent: 1, failed: 0 } },
        })),
      }),
    })
    await renderApp({
      role: 'officer',
      officerPermissions: ['broadcasts.send', 'events.view_full_roster'],
      path: `/events/${EVENT_ID}`,
    })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Разослать всем группам' }),
    )
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(dialog.textContent).toContain('Telegram: 1'))
    expect(screen.getByRole('checkbox', { name: /Telegram/ })).toBeChecked()
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Подтвердить и отправить' }),
    )
    expect(await screen.findByText('Результат рассылки')).toBeInTheDocument()
    expect(dialog.textContent).toContain('Пати 1')
    expect(dialog.textContent).toContain('Пати 2')
    expect(callApi).toHaveBeenCalledWith('broadcasts/groups-send', {
      eventId: EVENT_ID,
      groupIds: [GROUP_ID, second.id],
      channels: ['telegram', 'vk', 'max'],
    })
  })

  it('does not show the common broadcast without both officer permissions', async () => {
    respond({
      'events/get': () =>
        details({ groups: [group([{ userId: ANNA, isLeader: false }])] }),
    })
    await renderApp({
      role: 'officer',
      officerPermissions: ['broadcasts.send'],
      path: `/events/${EVENT_ID}`,
    })
    expect(
      screen.queryByRole('button', { name: 'Разослать всем группам' }),
    ).not.toBeInTheDocument()
  })

  it('uses the available panel height on desktop and keeps the mobile cap', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'matchMedia')
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: query.includes('64rem'),
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }),
    })
    respond({ 'events/get': () => manager() })
    const desktop = await renderApp({
      role: 'officer',
      path: `/events/${EVENT_ID}`,
    })
    const desktopList = await screen.findByRole('region', {
      name: 'Прокручиваемый список: Придут',
    })
    expect(desktopList).toHaveClass('flex-1')
    expect(desktopList).not.toHaveClass('max-h-(--virtual-height)')
    desktop.unmount()
    if (original) {
      Object.defineProperty(window, 'matchMedia', original)
    } else {
      Reflect.deleteProperty(window, 'matchMedia')
    }

    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    const mobileList = await screen.findByRole('region', {
      name: 'Прокручиваемый список: Придут',
    })
    expect(mobileList).toHaveClass('max-h-(--virtual-height)')
    expect(mobileList).not.toHaveClass('flex-1')
  })

  it('keeps wrapped group rows close together', async () => {
    respond({
      'events/get': () =>
        details({
          groups: [
            group(),
            { ...group(), id: '55555555-5555-4555-8555-555555555556' },
          ],
        }),
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    const groups = await screen.findByRole('list', { name: 'Группы события' })
    expect(groups).toHaveClass(/content-start/)
  })

  it('highlights the current participant in the free pool and group', async () => {
    sessionUserId.current = ANNA
    respond({
      'events/get': () =>
        details({
          participants: [person(ANNA, 'Анна'), person(BORIS, 'Борис')],
        }),
    })
    const { unmount } = await renderApp({
      role: 'officer',
      path: `/events/${EVENT_ID}`,
    })
    const pool = await screen.findByRole('list', { name: 'Придут' })
    const annaInPool = within(pool).getByText('Анна').closest('div.relative')!
    const borisInPool = within(pool).getByText('Борис').closest('div.relative')!
    expect(annaInPool).toHaveClass(/bg-item-highlight!?/)
    expect(borisInPool).not.toHaveClass(/bg-item-highlight!?/)

    unmount()
    respond({
      'events/get': () =>
        details({ groups: [group([{ userId: ANNA, isLeader: false }])] }),
    })
    await renderApp({ role: 'member', path: `/events/${EVENT_ID}` })
    const members = await screen.findByRole('list', {
      name: 'Состав «Пати 1»',
    })
    expect(within(members).getByText('Анна').closest('li')).toHaveClass(
      /bg-item-highlight!?/,
    )
    sessionUserId.current = null
  })

  it('uses class icons and shows group stats on hover', async () => {
    respond({
      'events/get': () =>
        manager({
          participants: [
            person(ANNA, 'Анна', {
              pa: 125,
              pz: 80,
              bu: null,
              hp: 1000,
              bd: 25,
            }),
          ],
          groups: [
            group([
              {
                userId: ANNA,
                isLeader: false,
                profile: {
                  gameNickname: 'Анна',
                  classId: 7,
                  className: 'Маг',
                  avatarUrl: null,
                  pa: 125,
                  pz: 80,
                  bu: null,
                  hp: 1000,
                  bd: 25,
                },
              },
            ]),
          ],
        }),
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    expect(
      screen.queryByRole('searchbox', { name: 'Поиск по нику' }),
    ).toBeNull()
    expect(
      screen.queryByRole('combobox', { name: 'Фильтр по классу' }),
    ).toBeNull()
    const countLabel = await screen.findByText('Людей в группе')
    expect(countLabel).toBeVisible()
    const countArea = countLabel.parentElement?.parentElement
    expect(countArea).not.toBeNull()
    expect(within(countArea!).getByText('1')).toBeVisible()
    expect(
      within(countArea!).getByRole('button', { name: 'Завершить событие' }),
    ).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Группы' })).toBeNull()
    const classFilter = await screen.findByRole('button', {
      name: 'Фильтр по классу Маг',
    })
    fireEvent.click(classFilter)
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith(
        'groups/pool-page',
        expect.objectContaining({ classIds: [7] }),
      ),
    )
    const member = await screen
      .findByText('Анна')
      .then((node) => node.closest('li'))
    expect(member).not.toBeNull()
    fireEvent.mouseEnter(member!)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('ПА')
    expect(screen.getByRole('tooltip')).toHaveTextContent('125')
    const actions = screen.getByRole('button', { name: 'Действия: Анна' })
    fireEvent.mouseEnter(actions)
    fireEvent.pointerDown(actions, {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
    })
    expect(
      await screen.findByRole('menuitem', { name: 'Характеристики' }),
    ).toBeVisible()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('filters visible group members but keeps groups and full counts', async () => {
    respond({
      'events/get': () =>
        manager({
          participants: [
            person(ANNA, 'Анна', { classId: 7 }),
            person(BORIS, 'Борис', { classId: 8, className: 'Воин' }),
            person(CAROL, 'Каролина', { classId: 7 }),
          ],
          groups: [
            group([
              { userId: ANNA, isLeader: false },
              { userId: BORIS, isLeader: false },
            ]),
            {
              ...group([{ userId: CAROL, isLeader: false }]),
              id: '55555555-5555-4555-8555-555555555556',
              name: 'Пати 2',
            },
          ],
        }),
    })
    const { router } = await renderApp({
      role: 'officer',
      path: `/events/${EVENT_ID}`,
    })

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Фильтр групп по классу Воин',
      }),
    )
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Фильтр групп по классу Воин' }),
      ).toHaveAttribute('aria-pressed', 'true'),
    )
    expect(
      screen.getByRole('heading', {
        name: 'Фильтр для сформированных групп',
      }),
    ).toBeVisible()

    const firstGroup = await screen.findByRole('list', {
      name: 'Состав «Пати 1»',
    })
    expect(within(firstGroup).getByText('Борис')).toBeVisible()
    expect(within(firstGroup).queryByText('Анна')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Пати 1 · 2' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Пати 2 · 1' })).toBeVisible()
    expect(screen.getByText('Нет участников выбранных классов.')).toBeVisible()
    expect(router.state.location.search).toMatchObject({ groupClassIds: [8] })
    expect(router.state.location.search.classIds).toBeUndefined()
    expect(
      screen.getByRole('button', { name: 'Фильтр по классу Воин' }),
    ).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(
      screen.getByRole('button', { name: 'Фильтр по классу Маг' }),
    )
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({
        classIds: [7],
        groupClassIds: [8],
      }),
    )
    expect(
      screen.getByRole('button', { name: 'Фильтр групп по классу Воин' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(within(firstGroup).getByText('Борис')).toBeVisible()
  })

  it('shows groups to a member without any management', async () => {
    respond({
      'events/get': () =>
        details({ groups: [group([{ userId: ANNA, isLeader: true }])] }),
    })
    await renderApp({ role: 'member', path: `/events/${EVENT_ID}` })
    const members = await screen.findByRole('list', { name: 'Состав «Пати 1»' })
    expect(members).toHaveTextContent('Анна — ПЛ')
    // Назначенный скрыт из свободного списка (GRP-01).
    expect(screen.queryByRole('list', { name: 'Придут' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Создать группу' })).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Фильтр групп по классу Маг' }),
    ).toBeNull()
    expect(screen.queryByRole('button', { name: /Перетащить/ })).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Завершить событие' }),
    ).toBeNull()
  })

  it('shows the closing result read-only (ACT-01, GRP-16)', async () => {
    respond({
      'events/get': () =>
        manager({
          canManageGroups: false,
          canClose: false,
          canAnswer: false,
          closedAt: '2026-11-14T20:00:00.000Z',
          participants: [
            person(ANNA, 'Анна', { status: 'visited' }),
            person(BORIS, 'Борис', { answer: null, status: 'unmarked' }),
          ],
          groups: [group([{ userId: ANNA, isLeader: false }])],
        }),
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    expect(
      await screen.findByRole('list', { name: 'Посетили' }),
    ).toHaveTextContent('Анна')
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Не отметились/ }))
    expect(
      await screen.findByRole('list', { name: 'Не отметились' }),
    ).toHaveTextContent('Борис')
    expect(screen.queryByRole('button', { name: 'Создать группу' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Действия/ })).toBeNull()
  })
})

describe('event groups: management (GRP-03–10)', () => {
  it('creates a group through the form and rejects an empty name', async () => {
    respond({
      'events/get': () => manager(),
      'groups/create': () => ({ groups: [group()] }),
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Создать группу' }),
    )
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: 'Создать' }))
    expect(await dialog.findByText('Заполните поле')).toBeVisible()
    expect(callApi).not.toHaveBeenCalledWith('groups/create', expect.anything())

    fireEvent.change(dialog.getByLabelText('Название группы'), {
      target: { value: 'Пати 1' },
    })
    fireEvent.click(dialog.getByRole('button', { name: 'Создать' }))
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith('groups/create', {
        eventId: EVENT_ID,
        name: 'Пати 1',
      }),
    )
    expect(await screen.findByRole('heading', { name: /Пати 1/ })).toBeVisible()
  })

  it('moves a member into a group from the row menu (GRP-04, GRP-05)', async () => {
    respond({
      'events/get': () => manager({ groups: [group()] }),
      'groups/move': () => ({
        groups: [group([{ userId: ANNA, isLeader: false }])],
      }),
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    const trigger = await screen.findByRole('button', {
      name: 'Действия: Анна',
    })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Пати 1' }))
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith('groups/move', {
        eventId: EVENT_ID,
        userId: ANNA,
        groupId: GROUP_ID,
        position: null,
      }),
    )
    expect(
      await screen.findByRole('list', { name: 'Состав «Пати 1»' }),
    ).toHaveTextContent('Анна')
  })

  it('shows a locked group as read-only and lets a manager reopen it', async () => {
    const protectedGroup = group([{ userId: ANNA, isLeader: false }], {
      isLocked: true,
    })
    respond({
      'events/get': () => manager({ groups: [protectedGroup] }),
      'groups/set-locked': () => ({
        groups: [group(protectedGroup.members, { isLocked: false })],
      }),
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })

    const unlockButton = await screen.findByRole('button', {
      name: 'Разблокировать состав группы «Пати 1»',
    })
    expect(unlockButton).toBeEnabled()
    expect(unlockButton.className).toContain('from-button-primary-from')
    expect(
      screen.getByRole('button', { name: 'Переименовать «Пати 1»' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Перетащить Анна' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('combobox', { name: 'Лидер группы «Пати 1»' }),
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Удалить' })).toBeDisabled()
    expect(
      screen.getByRole('button', { name: /Скопировать ники/ }),
    ).toBeEnabled()

    const lockedMemberActions = await screen.findByRole('button', {
      name: 'Действия: Анна',
    })
    fireEvent.keyDown(lockedMemberActions, { key: 'Enter' })
    expect(screen.queryByRole('menuitem', { name: 'Пати 1' })).toBeNull()
    fireEvent.keyDown(lockedMemberActions, { key: 'Escape' })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Разблокировать состав группы «Пати 1»',
      }),
    )
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith('groups/set-locked', {
        groupId: GROUP_ID,
        isLocked: false,
      }),
    )
  })

  it('places the lock action after delete and names the action clearly', async () => {
    respond({ 'events/get': () => manager({ groups: [group()] }) })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })

    const actions = await screen.findByRole('group', {
      name: 'Действия группы «Пати 1»',
    })
    const buttons = within(actions).getAllByRole('button')
    expect(
      buttons.map(
        (button) =>
          button.getAttribute('aria-label') ?? button.textContent?.trim(),
      ),
    ).toEqual([
      'Скопировать ники',
      'Удалить',
      'Зафиксировать состав группы «Пати 1»',
    ])
  })

  it('shows the lock to a group member without exposing its controls', async () => {
    sessionUserId.current = ANNA
    respond({
      'events/get': () =>
        details({
          participants: [person(ANNA, 'Анна')],
          groups: [
            group([{ userId: ANNA, isLeader: false }], { isLocked: true }),
          ],
        }),
    })
    await renderApp({ role: 'member', path: `/events/${EVENT_ID}` })

    expect(await screen.findByText('Группа закрыта')).toBeVisible()
    expect(
      screen.queryByRole('button', {
        name: 'Разблокировать состав группы «Пати 1»',
      }),
    ).toBeNull()
  })

  it('does not copy nicknames of an empty group (GRP-10)', async () => {
    respond({ 'events/get': () => manager({ groups: [group()] }) })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    fireEvent.click(await screen.findByRole('button', { name: /ники/i }))
    expect(toast).toHaveBeenCalledWith('В группе никого нет: копировать нечего')
  })

  it('explains a change rejected because the event was closed', async () => {
    respond({
      'events/get': () => manager({ groups: [group()] }),
      'groups/move': () => {
        throw new AppError('state_conflict', { reason: 'closed' })
      },
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    const trigger = await screen.findByRole('button', {
      name: 'Действия: Анна',
    })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Пати 1' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Событие уже закрыто: группы больше не меняются',
      ),
    )
  })
})

describe('closing (EVT-08)', () => {
  it('asks for confirmation, warns without groups and closes', async () => {
    respond({
      'events/get': () => manager(),
      'events/close': () =>
        manager({
          canManageGroups: false,
          canClose: false,
          closedAt: '2026-11-14T20:00:00.000Z',
        }),
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Завершить событие' }),
    )
    const dialog = within(await screen.findByRole('alertdialog'))
    expect(
      dialog.getByText('Групп нет: никто не получит «Посетил».'),
    ).toBeVisible()
    expect(callApi).not.toHaveBeenCalledWith('events/close', expect.anything())
    fireEvent.click(dialog.getByRole('button', { name: 'Завершить' }))
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith('events/close', { id: EVENT_ID }),
    )
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Завершить событие' }),
      ).toBeNull(),
    )
  })
})

describe('group templates (GRP-12, GRP-15)', () => {
  const templates: GroupTemplateCatalogResponse = {
    items: [
      {
        id: '77777777-7777-4777-8777-777777777777',
        name: 'Основа',
        createdBy: { gameNickname: 'Офицер' },
        groupCount: 1,
        memberCount: 1,
      },
    ],
  }

  it('asks before replacing existing groups with a template', async () => {
    respond({
      'events/get': () => manager({ groups: [group()] }),
      'group-templates/catalog': () => templates,
      'group-templates/apply': () => ({ groups: [group()] }),
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Шаблоны групп' }),
    )
    const library = within(await screen.findByRole('dialog'))
    expect(await library.findByText(/1 из 20/)).toBeVisible()
    fireEvent.click(await library.findByRole('button', { name: 'Применить' }))
    const confirm = within(await screen.findByRole('alertdialog'))
    expect(callApi).not.toHaveBeenCalledWith(
      'group-templates/apply',
      expect.anything(),
    )
    fireEvent.click(confirm.getByRole('button', { name: 'Заменить группы' }))
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith('group-templates/apply', {
        eventId: EVENT_ID,
        templateId: templates.items[0]!.id,
      }),
    )
  })

  it('asks to open locked groups before applying a template', async () => {
    respond({
      'events/get': () => manager({ groups: [group([], { isLocked: true })] }),
      'group-templates/catalog': () => templates,
      'groups/set-locked': () => ({ groups: [group()] }),
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Шаблоны групп' }),
    )
    const library = within(await screen.findByRole('dialog'))
    fireEvent.click(await library.findByRole('button', { name: 'Применить' }))

    const prompt = within(
      await screen.findByRole('dialog', {
        name: 'Сначала откройте закрытые группы',
      }),
    )
    expect(prompt.getByText('Пати 1')).toBeVisible()
    expect(callApi).not.toHaveBeenCalledWith(
      'group-templates/apply',
      expect.anything(),
    )
    fireEvent.click(prompt.getByRole('button', { name: 'Понятно' }))
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Разблокировать состав группы «Пати 1»',
      }),
    )
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith('groups/set-locked', {
        groupId: GROUP_ID,
        isLocked: false,
      }),
    )
  })

  it('loads and updates a shared template in place; cancel leaves it unchanged', async () => {
    const templateId = templates.items[0]!.id
    let name = 'Основа'
    const detail = {
      id: templateId,
      name: 'Основа',
      createdBy: { gameNickname: 'Офицер' },
      groups: [
        {
          name: 'Передовая',
          members: [
            {
              userId: ANNA,
              gameNickname: 'Анна',
              classId: 7,
              className: 'Маг',
              isLeader: true,
              pa: 125,
              pz: 80,
              bu: null,
              hp: 1000,
              bd: 25,
            },
          ],
        },
      ],
    }
    respond({
      'events/get': () => manager(),
      'group-templates/catalog': () => ({
        items: [{ ...templates.items[0]!, name }],
      }),
      'group-templates/get': () => ({ ...detail, name }),
      'catalog/classes': () => CLASS_CATALOG,
      'roster/page': () => ({ items: [], nextCursor: null }),
      'group-templates/save': (body) => {
        const input = body as { id?: string; name: string }
        expect(input.id).toBe(templateId)
        name = input.name
        return { item: { ...detail, name } }
      },
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Шаблоны групп' }),
    )
    const library = within(await screen.findByRole('dialog'))
    fireEvent.click(await library.findByRole('button', { name: 'Изменить' }))
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith('group-templates/get', {
        id: templateId,
      }),
    )
    await screen.findByLabelText('Название шаблона', {}, { timeout: 5_000 })
    const loadedEditor = within(
      screen.getByRole('dialog', { name: 'Редактировать шаблон групп' }),
    )
    expect(
      await loadedEditor.findByDisplayValue('Основа', {}, { timeout: 5_000 }),
    ).toBeVisible()
    expect(
      await loadedEditor.findByLabelText(
        'Название группы 1',
        {},
        { timeout: 5_000 },
      ),
    ).toHaveValue('Передовая')
    expect(
      loadedEditor.getByRole('list', { name: 'Участники группы Передовая' }),
    ).toHaveTextContent('Анна')

    fireEvent.change(loadedEditor.getByLabelText('Название шаблона'), {
      target: { value: 'Основа обновлённая' },
    })
    fireEvent.click(
      loadedEditor.getByRole('button', { name: 'Сохранить шаблон' }),
    )
    await waitFor(() =>
      expect(callApi).toHaveBeenCalledWith(
        'group-templates/save',
        expect.objectContaining({ id: templateId, name: 'Основа обновлённая' }),
      ),
    )
    expect(await screen.findByText('Основа обновлённая')).toBeVisible()

    fireEvent.click(await screen.findByRole('button', { name: 'Изменить' }))
    await screen.findByLabelText('Название шаблона', {}, { timeout: 5_000 })
    const loadedCancelled = within(
      screen.getByRole('dialog', { name: 'Редактировать шаблон групп' }),
    )
    await loadedCancelled.findByDisplayValue('Основа обновлённая')
    fireEvent.change(loadedCancelled.getByLabelText('Название шаблона'), {
      target: { value: 'Черновик, который отменят' },
    })
    fireEvent.click(loadedCancelled.getByRole('button', { name: 'Отмена' }))
    expect(await screen.findByText('Основа обновлённая')).toBeVisible()
    expect(screen.queryByText('Черновик, который отменят')).toBeNull()
  })

  it('shows five stats, filters one class with server search, and adds a participant', async () => {
    const page = vi.fn<(body: unknown) => unknown>((body: unknown) => {
      const request = body as { classId?: number; search?: string }
      if (request.search || request.classId) {
        return { items: [ANNA_ROSTER], nextCursor: null }
      }
      return { items: [ANNA_ROSTER], nextCursor: null }
    })
    respond({
      'events/get': () => manager(),
      'group-templates/catalog': () => ({ items: [] }),
      'catalog/classes': () => CLASS_CATALOG,
      'roster/page': page,
      'group-templates/save': () => ({ items: [] }),
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Шаблоны групп' }),
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Новый шаблон' }))

    const builder = within(await screen.findByRole('dialog'))
    const pool = await builder.findByRole('list', {
      name: 'Свободные участники',
    })
    const anna = within(pool).getByText('Анна').closest('li')!
    for (const value of ['125', '80', '—', '25']) {
      expect(within(anna).getByText(value)).toBeVisible()
    }
    expect(builder.getByText('ХП')).toBeVisible()
    expect(within(anna).getByText(/1\s000/)).toBeVisible()

    fireEvent.click(builder.getByRole('button', { name: 'Создать группу' }))
    const addAnna = builder.getByRole('button', {
      name: 'Действия: Анна',
    })
    fireEvent.keyDown(addAnna, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Пати 1' }))
    const assigned = builder.getByRole('list', {
      name: 'Участники группы Пати 1',
    })
    expect(within(assigned).getByText('Анна')).toBeVisible()
    expect(within(assigned).queryByText(/1\s000/)).toBeNull()

    fireEvent.change(
      builder.getByRole('searchbox', { name: 'Поиск в составе' }),
      {
        target: { value: 'Анна' },
      },
    )
    const classFilter = builder.getByRole('combobox', {
      name: 'Фильтр по классу',
    })
    fireEvent.click(classFilter)
    fireEvent.click(await screen.findByRole('option', { name: 'Маг' }))
    await waitFor(
      () =>
        expect(page).toHaveBeenCalledWith(
          expect.objectContaining({ classId: 7, search: 'Анна', cursor: null }),
        ),
      { timeout: 2000 },
    )
  })

  it('loads the next participant page and prevents adding a 51st group member', async () => {
    const members = Array.from({ length: 50 }, (_, index) => ({
      userId: `66666666-6666-4666-8666-${String(index + 1).padStart(12, '0')}`,
      isLeader: false,
    }))
    const participants = members.map((member, index) =>
      person(member.userId, `Состав${index + 1}`),
    )
    const page = vi.fn<(body: unknown) => unknown>((body: unknown) => {
      const request = body as { cursor?: string | null }
      return request.cursor
        ? {
            items: [
              {
                ...ANNA_ROSTER,
                id: BORIS,
                gameNickname: 'Борис',
                classId: 8,
                className: 'Воин',
              },
            ],
            nextCursor: null,
          }
        : { items: [ANNA_ROSTER], nextCursor: 'следующая' }
    })
    respond({
      'events/get': () =>
        manager({
          participants: [...participants, person(ANNA, 'Анна')],
          groups: [group(members)],
        }),
      'group-templates/catalog': () => ({ items: [] }),
      'catalog/classes': () => CLASS_CATALOG,
      'roster/page': page,
    })
    await renderApp({ role: 'officer', path: `/events/${EVENT_ID}` })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Шаблоны групп' }),
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Сохранить как шаблон' }),
    )
    const builder = within(await screen.findByRole('dialog'))
    expect(
      await builder.findByRole('list', { name: 'Свободные участники' }),
    ).toHaveTextContent('Анна')
    expect(await builder.findByText('Борис')).toBeVisible()
    await waitFor(() =>
      expect(page).toHaveBeenLastCalledWith({ cursor: 'следующая' }),
    )

    const add = builder.getByRole('button', { name: 'Действия: Анна' })
    fireEvent.keyDown(add, { key: 'Enter' })
    expect(
      await screen.findByRole('menuitem', { name: 'Пати 1 · максимум 50' }),
    ).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('finalPosition (GRP-07)', () => {
  const groups = [
    group([
      { userId: 'a', isLeader: false },
      { userId: 'b', isLeader: false },
      { userId: 'c', isLeader: false },
    ]),
  ]

  it('accounts for removing the person before inserting', () => {
    // a — на место c: после снятия a строка c стоит на индексе 1.
    expect(finalPosition(groups, 'a', GROUP_ID, 2)).toBe(1)
    // c — на место a: индекс не меняется.
    expect(finalPosition(groups, 'c', GROUP_ID, 0)).toBe(0)
    // Человек из другой группы или пула — как есть.
    expect(finalPosition(groups, 'z', GROUP_ID, 1)).toBe(1)
  })
})
