import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  activityEvent,
  activityEvents,
  activityHistory,
  activityMember,
  activitySummary,
  attendanceRating,
  correctActivitySummary,
  monthTop,
} from '../../supabase/functions/_shared/activity/service.ts'
import type { AppDeps } from '../../supabase/functions/_shared/app.ts'
import { createRoutes } from '../../supabase/functions/_shared/app.ts'
import {
  GUEST,
  type Actor,
} from '../../supabase/functions/_shared/auth/actor.ts'
import type { AccessRole } from '../../supabase/functions/_shared/contracts/account.ts'
import { moscowToUtc } from '../../supabase/functions/_shared/contracts/moscow-time.ts'
import {
  closeEvent,
  createEvent,
  ensureWeeklyEvents,
  respondToEvent,
} from '../../supabase/functions/_shared/events/service.ts'
import {
  createGroup,
  moveMember,
  setGroupLeader,
} from '../../supabase/functions/_shared/groups/service.ts'
import {
  actorOf,
  createAuthUser,
  createProfiledUser,
  resetAppData,
  testDb,
  testDeps,
} from './support.ts'

const db = testDb()
// Четверг 12.11.2026 12:00 МСК.
let now = moscowToUtc('2026-11-12', '12:00')
const deps: AppDeps = { ...testDeps(db), now: () => now }

beforeEach(async () => {
  now = moscowToUtc('2026-11-12', '12:00')
  await resetAppData(db)
})
afterAll(() => db.destroy())

const rejects = (promise: Promise<unknown>, code: string) =>
  expect(promise).rejects.toMatchObject({ code })

async function roleActor(role: AccessRole, nickname?: string) {
  const user = await createProfiledUser(db, role)
  if (nickname) {
    await db
      .updateTable('app.profiles')
      .set({ game_nickname: nickname })
      .where('id', '=', user.id)
      .execute()
  }
  return { user, actor: await actorOf(db, user.id) }
}

type Person = Awaited<ReturnType<typeof roleActor>>

/**
 * Событие с датой начала МСК: `visit` — в группе (первый — лидер),
 * `answer` — ответили «Приду» вне группы. Остальные — без ответа.
 */
async function closedEvent(
  officer: Person,
  date: string,
  { visit = [], answer = [] }: { visit?: Person[]; answer?: Person[] },
  title = 'Рейд',
  type: 'pvp' | 'pve' | 'clan' = 'pvp',
) {
  const event = await createEvent(deps, officer.actor, {
    title,
    type,
    date,
    time: '20:00',
    description: 'Описание',
  })
  // Ответы принимаются до начала: время сервера сдвигается назад.
  const saved = now
  now = moscowToUtc(date, '00:00')
  for (const person of answer) {
    await respondToEvent(deps, person.actor, {
      eventId: event.id,
      answer: 'yes',
    })
  }
  now = saved
  if (visit.length > 0) {
    const { groups } = await createGroup(deps, officer.actor, {
      eventId: event.id,
      name: 'Пати',
    })
    for (const person of visit) {
      await moveMember(deps, officer.actor, {
        eventId: event.id,
        userId: person.user.id,
        groupId: groups[0]!.id,
      })
    }
    await setGroupLeader(deps, officer.actor, {
      groupId: groups[0]!.id,
      userId: visit[0]!.user.id,
    })
  }
  await closeEvent(deps, officer.actor, { id: event.id })
  return event
}

describe('activity: access (01-roles, Q-25)', () => {
  it('opens the tracking to officers and admins, the rating to all members', async () => {
    const incomplete = await actorOf(db, (await createAuthUser()).id)
    const member = await roleActor('member')
    const event = await closedEvent(
      await roleActor('officer'),
      '2026-11-01',
      {},
    )
    const outsiders: [Actor, string][] = [
      [GUEST, 'not_authenticated'],
      [incomplete, 'registration_incomplete'],
      [(await roleActor('applicant')).actor, 'forbidden'],
      [(await roleActor('reader')).actor, 'forbidden'],
    ]
    for (const [actor, code] of [
      ...outsiders,
      [member.actor, 'forbidden'] as [Actor, string],
    ]) {
      await rejects(activitySummary(deps, actor, {}), code)
      await rejects(activityHistory(deps, actor, {}), code)
      await rejects(activityEvents(deps, actor, {}), code)
      await rejects(activityEvent(deps, actor, { eventId: event.id }), code)
      await rejects(
        activityMember(deps, actor, { userId: member.user.id }),
        code,
      )
    }
    for (const [actor, code] of outsiders) {
      await rejects(attendanceRating(deps, actor), code)
      await rejects(monthTop(deps, actor), code)
    }
    expect((await attendanceRating(deps, member.actor)).eventCount).toBe(1)
    expect((await monthTop(deps, member.actor)).eventCount).toBe(1)

    const master = await roleActor('master')
    expect((await activitySummary(deps, master.actor, {})).eventCount).toBe(1)
    expect(
      (await activityHistory(deps, master.actor, {})).items.length,
    ).toBeGreaterThan(0)
    expect((await activityEvents(deps, master.actor, {})).items).toHaveLength(1)
  })

  it('registers separate correction routes and reports their permissions', async () => {
    const user = await createProfiledUser(db, 'officer', {
      officerPermissions: ['activity.view_export'],
    })
    const actor = await actorOf(db, user.id)
    const routes = createRoutes(deps)

    expect(routes).toHaveProperty('activity/correct-rating')
    expect(routes).toHaveProperty('activity/correct-summary')

    const rating = await attendanceRating(deps, actor)
    const summary = await activitySummary(deps, actor, {})
    expect(rating).toHaveProperty('canCorrect', false)
    expect(summary).toHaveProperty('canCorrect', false)
  })

  it('synchronizes corrected counts and keeps the event history unchanged', async () => {
    const officer = await roleActor('officer')
    const target = await roleActor('member', 'Поправка')
    await db
      .updateTable('app.profiles')
      .set({ joined_on: '2026-11-01' })
      .where('id', '=', target.user.id)
      .execute()
    const event = await closedEvent(officer, '2026-11-02', {
      visit: [target],
    })
    const routes = createRoutes(deps)
    const beforeAudit = await db
      .selectFrom('app.audit_log')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow()
    const beforeNotifications = await db
      .selectFrom('app.user_notifications')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow()

    await routes['activity/correct-summary']!({
      actor: officer.actor,
      body: {
        userId: target.user.id,
        visited: 3,
        missed: 1,
        unmarked: 0,
      },
      headers: new Headers(),
    })

    let summary = await activitySummary(deps, officer.actor, {})
    let row = summary.items.find((item) => item.userId === target.user.id)
    expect(row).toMatchObject({
      visited: 3,
      missed: 1,
      unmarked: 0,
      percent: 75,
    })
    let rating = await attendanceRating(deps, officer.actor)
    let ratingRow = rating.items.find((item) => item.userId === target.user.id)
    expect(ratingRow).toMatchObject({
      visited: 3,
      missed: 1,
      unmarked: 0,
      percent: 75,
      leaderCount: 1,
      daysInGuild: 11,
    })

    const period = await activitySummary(deps, officer.actor, {
      from: '2026-11-02',
      to: '2026-11-02',
    })
    expect(
      period.items.find((item) => item.userId === target.user.id),
    ).toMatchObject({
      visited: 1,
      missed: 0,
      unmarked: 0,
      percent: 100,
    })
    expect(period.canCorrect).toBe(true)

    await routes['activity/correct-rating']!({
      actor: officer.actor,
      body: {
        userId: target.user.id,
        visited: 2,
        missed: 1,
        unmarked: 0,
        leaderCount: 5,
        daysInGuild: 7,
      },
      headers: new Headers(),
    })
    summary = await activitySummary(deps, officer.actor, {})
    row = summary.items.find((item) => item.userId === target.user.id)
    expect(row).toMatchObject({
      visited: 2,
      missed: 1,
      unmarked: 0,
      percent: 67,
    })
    rating = await attendanceRating(deps, officer.actor)
    ratingRow = rating.items.find((item) => item.userId === target.user.id)
    expect(ratingRow).toMatchObject({
      visited: 2,
      missed: 1,
      unmarked: 0,
      percent: 67,
      leaderCount: 5,
      daysInGuild: 7,
    })

    now = moscowToUtc('2026-11-13', '12:00')
    rating = await attendanceRating(deps, officer.actor)
    expect(
      rating.items.find((item) => item.userId === target.user.id)?.daysInGuild,
    ).toBe(8)

    const history = await activityHistory(deps, officer.actor, {
      search: 'Поправка',
    })
    expect(history.items).toMatchObject([
      { eventId: event.id, status: 'visited', isLeader: true },
    ])
    expect(
      Number(
        (
          await db
            .selectFrom('app.audit_log')
            .select((eb) => eb.fn.countAll<number>().as('count'))
            .executeTakeFirstOrThrow()
        ).count,
      ),
    ).toBe(Number(beforeAudit.count))
    expect(
      Number(
        (
          await db
            .selectFrom('app.user_notifications')
            .select((eb) => eb.fn.countAll<number>().as('count'))
            .executeTakeFirstOrThrow()
        ).count,
      ),
    ).toBe(Number(beforeNotifications.count))

    await closedEvent(officer, '2026-11-03', { visit: [target] })
    summary = await activitySummary(deps, officer.actor, {})
    expect(
      summary.items.find((item) => item.userId === target.user.id),
    ).toMatchObject({
      visited: 3,
      missed: 1,
      unmarked: 0,
      percent: 75,
    })
  })

  it('validates exact correction values and denies officers without the matching right', async () => {
    const unprivileged = await createProfiledUser(db, 'officer', {
      officerPermissions: ['activity.view_export'],
    })
    const actor = await actorOf(db, unprivileged.id)
    const target = await roleActor('member')
    const routes = createRoutes(deps)

    await rejects(
      routes['activity/correct-summary']!({
        actor,
        body: { userId: target.user.id, visited: 1, missed: 0, unmarked: 0 },
        headers: new Headers(),
      }),
      'forbidden',
    )
    await rejects(
      routes['activity/correct-rating']!({
        actor,
        body: {
          userId: target.user.id,
          visited: -1,
          missed: 0,
          unmarked: 0,
          leaderCount: 0,
          daysInGuild: 0,
        },
        headers: new Headers(),
      }),
      'forbidden',
    )

    const master = await roleActor('master')
    await rejects(
      routes['activity/correct-summary']!({
        actor: master.actor,
        body: { userId: target.user.id, visited: 0.5, missed: 0, unmarked: 0 },
        headers: new Headers(),
      }),
      'validation_failed',
    )
    await rejects(
      routes['activity/correct-summary']!({
        actor: master.actor,
        body: { userId: target.user.id, visited: -1, missed: 0, unmarked: 0 },
        headers: new Headers(),
      }),
      'validation_failed',
    )
  })
})

describe('activity: summary and rating (ACT-04, ACT-05, ACT-14–16)', () => {
  it('counts statuses, percent per own records and leaders only in the rating', async () => {
    const officer = await roleActor('officer', 'Офицер')
    const a = await roleActor('member', 'Анна')
    const b = await roleActor('member', 'Борис')
    await closedEvent(officer, '2026-11-01', { visit: [a, b] })
    await closedEvent(officer, '2026-11-02', { visit: [a], answer: [b] })
    // Вступивший позже имеет записи только с третьего события (Q-49).
    const c = await roleActor('member', 'Вера')
    await closedEvent(officer, '2026-11-03', { visit: [c], answer: [a] })

    const summary = await activitySummary(deps, officer.actor, {})
    expect(summary.eventCount).toBe(3)
    const byName = Object.fromEntries(
      summary.items.map((row) => [row.gameNickname, row]),
    )
    expect(byName['Анна']).toMatchObject({
      visited: 2,
      missed: 1,
      unmarked: 0,
      percent: 67,
    })
    expect(byName['Борис']).toMatchObject({
      visited: 1,
      missed: 1,
      unmarked: 1,
      percent: 33,
    })
    expect(byName['Вера']).toMatchObject({ visited: 1, percent: 100 })
    expect(byName['Офицер']).toMatchObject({ unmarked: 3, percent: 0 })
    expect(Object.keys(byName['Анна']!)).not.toContain('leaderCount')
    expect(summary.items.map((row) => row.gameNickname)).toEqual([
      'Анна',
      'Вера',
      'Борис',
      'Офицер',
    ])

    await db
      .updateTable('app.profiles')
      .set({ joined_on: '2026-11-02' })
      .where('id', '=', a.user.id)
      .execute()
    const rating = await attendanceRating(deps, a.actor)
    const anna = rating.items.find((row) => row.userId === a.user.id)
    expect(anna).toMatchObject({ leaderCount: 2, percent: 67, daysInGuild: 10 })
    const vera = rating.items.find((row) => row.userId === c.user.id)
    expect(vera).toMatchObject({ leaderCount: 1, percent: 100 })
  })

  it('filters by period on the Moscow start date and by class (ACT-09, Q-50)', async () => {
    const officer = await roleActor('officer')
    const a = await roleActor('member', 'Анна')
    // 23:30 МСК 31 октября = 20:30 UTC: событие относится к октябрю.
    const event = await createEvent(deps, officer.actor, {
      title: 'Поздний',
      type: 'pvp',
      date: '2026-10-31',
      time: '23:30',
      description: 'Описание',
    })
    const { groups } = await createGroup(deps, officer.actor, {
      eventId: event.id,
      name: 'Пати',
    })
    await moveMember(deps, officer.actor, {
      eventId: event.id,
      userId: a.user.id,
      groupId: groups[0]!.id,
    })
    await closeEvent(deps, officer.actor, { id: event.id })
    await closedEvent(officer, '2026-11-01', {})

    const october = await activitySummary(deps, officer.actor, {
      from: '2026-10-31',
      to: '2026-10-31',
    })
    expect(october.eventCount).toBe(1)
    expect(october.items.find((row) => row.userId === a.user.id)?.visited).toBe(
      1,
    )
    const november = await activitySummary(deps, officer.actor, {
      from: '2026-11-01',
    })
    expect(november.eventCount).toBe(1)
    expect(
      november.items.find((row) => row.userId === a.user.id)?.visited,
    ).toBe(0)

    await db
      .updateTable('app.profiles')
      .set({ class_id: 2 })
      .where('id', '=', a.user.id)
      .execute()
    const mages = await activitySummary(deps, officer.actor, { classId: 2 })
    expect(mages.items.map((row) => row.userId)).toEqual([a.user.id])
    const selected = await activitySummary(deps, officer.actor, {
      classIds: [1, 2],
    })
    expect(selected.items.map((row) => row.userId)).toContain(a.user.id)
    expect(
      await activitySummary(deps, officer.actor, { classIds: [] }),
    ).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({ userId: a.user.id }),
      ]),
    })
    await rejects(
      activitySummary(deps, officer.actor, { classIds: Array(19).fill(1) }),
      'validation_failed',
    )

    await rejects(
      activitySummary(deps, officer.actor, {
        from: '2026-11-02',
        to: '2026-11-01',
      }),
      'validation_failed',
    )
  })

  it('keeps readers in history and summary but not in the rating (Q-53, ACT-17)', async () => {
    const officer = await roleActor('officer')
    const a = await roleActor('member', 'Анна')
    const gone = await roleActor('member', 'Удалён')
    await closedEvent(officer, '2026-11-01', { visit: [a, gone] })
    await db
      .updateTable('app.profiles')
      .set({ access_role: 'reader' })
      .where('id', '=', a.user.id)
      .execute()

    const summary = await activitySummary(deps, officer.actor, {})
    expect(summary.items.find((row) => row.userId === a.user.id)).toMatchObject(
      { isReader: true, visited: 1 },
    )
    const rating = await attendanceRating(deps, officer.actor)
    expect(rating.items.some((row) => row.userId === a.user.id)).toBe(false)
    const history = await activityHistory(deps, officer.actor, {})
    expect(
      history.items.find((row) => row.userId === a.user.id)?.isReader,
    ).toBe(true)

    // Удалённый пользователь исчезает из истории и показателей (ACT-17).
    await db.deleteFrom('app.profiles').where('id', '=', gone.user.id).execute()
    const after = await activityHistory(deps, officer.actor, {})
    expect(after.items.some((row) => row.userId === gone.user.id)).toBe(false)
    const event = await activityEvent(deps, officer.actor, {
      eventId: after.items[0]!.eventId,
    })
    expect(event.counts.visited).toBe(1)
  })
})

describe('activity: history, events and member (ACT-06–08)', () => {
  it('pages history by cursor without gaps, newest events first, with search', async () => {
    const officer = await roleActor('officer', 'Офицер')
    const a = await roleActor('member', 'Анна')
    const b = await roleActor('member', 'Борис')
    await closedEvent(officer, '2026-11-01', { visit: [a] }, 'Рейд')
    await closedEvent(officer, '2026-11-02', { visit: [b] }, 'Осада')

    const seen: string[] = []
    let cursor: string | null = null
    do {
      const page: Awaited<ReturnType<typeof activityHistory>> =
        await activityHistory(deps, officer.actor, { cursor, limit: 2 })
      seen.push(
        ...page.items.map((row) => `${row.eventTitle}:${row.gameNickname}`),
      )
      cursor = page.nextCursor
    } while (cursor)
    expect(seen).toEqual([
      'Осада:Анна',
      'Осада:Борис',
      'Осада:Офицер',
      'Рейд:Анна',
      'Рейд:Борис',
      'Рейд:Офицер',
    ])

    const search = await activityHistory(deps, officer.actor, {
      search: 'осад',
    })
    expect(search.items).toHaveLength(3)
    const byNick = await activityHistory(deps, officer.actor, {
      search: 'Борис',
    })
    expect(byNick.items.map((row) => row.status)).toEqual([
      'visited',
      'unmarked',
    ])
    expect(byNick.items[0]).toMatchObject({
      groupName: 'Пати',
      isLeader: true,
      dateMsk: '2026-11-02',
    })
    expect(byNick.items[1]!.groupName).toBeNull()
    await rejects(
      activityHistory(deps, officer.actor, { cursor: 'bad' }),
      'validation_failed',
    )
  })

  it('lists closed events and shows one event and one member', async () => {
    const officer = await roleActor('officer')
    const a = await roleActor('member')
    const b = await roleActor('member')
    const first = await closedEvent(officer, '2026-11-01', {
      visit: [a],
      answer: [b],
    })
    await closedEvent(officer, '2026-11-02', { answer: [a] })
    // Незакрытое событие в выбор не попадает.
    await createEvent(deps, officer.actor, {
      title: 'Будущее',
      type: 'pvp',
      date: '2026-11-20',
      time: '20:00',
      description: 'Описание',
    })

    const events = await activityEvents(deps, officer.actor, {})
    expect(events.items.map((row) => row.dateMsk)).toEqual([
      '2026-11-02',
      '2026-11-01',
    ])

    const one = await activityEvent(deps, officer.actor, { eventId: first.id })
    expect(one.counts).toEqual({ visited: 1, missed: 1, unmarked: 1, total: 3 })
    expect(one.rows[0]).toMatchObject({ userId: a.user.id, groupName: 'Пати' })
    expect(
      (
        await activityEvent(deps, officer.actor, {
          eventId: first.id,
          classIds: [2],
        })
      ).rows,
    ).toHaveLength(0)
    expect(
      (await activityHistory(deps, officer.actor, { classIds: [1] })).items
        .length,
    ).toBeGreaterThan(0)
    await rejects(
      activityEvent(deps, officer.actor, {
        eventId: (
          await createEvent(deps, officer.actor, {
            title: 'Открытое',
            type: 'pvp',
            date: '2026-11-20',
            time: '20:00',
            description: 'Описание',
          })
        ).id,
      }),
      'not_found',
    )

    const member = await activityMember(deps, officer.actor, {
      userId: a.user.id,
    })
    expect(member.stats).toEqual({
      visited: 1,
      missed: 1,
      unmarked: 0,
      total: 2,
      percent: 50,
    })
    expect(member.items.map((row) => row.status)).toEqual(['missed', 'visited'])
    expect(member.nextCursor).toBeNull()
  })
})

describe('activity/month-top (ACT-12, ACT-13)', () => {
  it('ranks current members of the Moscow month with at least one visit', async () => {
    const officer = await roleActor('officer')
    const people = await Promise.all(
      ['Анна', 'Борис', 'Вера', 'Глеб', 'Дина', 'Егор', 'Жора'].map((name) =>
        roleActor('member', name),
      ),
    )
    const [anna, boris, vera, gleb, dina, egor, zhora] = people
    // Октябрь не учитывается.
    await closedEvent(officer, '2026-10-30', { visit: [zhora!] })
    await closedEvent(officer, '2026-11-01', {
      visit: [anna!, boris!, vera!, gleb!, dina!, egor!],
    })
    await closedEvent(officer, '2026-11-02', { visit: [boris!, anna!] })

    const top = await monthTop(deps, officer.actor)
    expect(top.month).toBe('2026-11')
    expect(top.eventCount).toBe(2)
    expect(top.items.map((row) => row.gameNickname)).toEqual([
      'Анна',
      'Борис',
      'Вера',
      'Глеб',
      'Дина',
    ])
    expect(top.items[1]).toMatchObject({ visited: 2, total: 2, leaderCount: 1 })
  })

  it('is empty without closed events of the month', async () => {
    const member = await roleActor('member')
    const top = await monthTop(deps, member.actor)
    expect(top).toEqual({ month: '2026-11', eventCount: 0, items: [] })
  })
})

describe('activity: PvP-only accounting (ACT-24)', () => {
  it('uses only PvP records in every activity view and correction baseline', async () => {
    const officer = await roleActor('officer', 'Офицер')
    const member = await roleActor('member', 'Анна')
    const pvp = await closedEvent(
      officer,
      '2026-11-01',
      { visit: [member] },
      'Рейд PvP',
      'pvp',
    )
    const pve = await closedEvent(
      officer,
      '2026-11-02',
      { visit: [member] },
      'Подземелье PvE',
      'pve',
    )
    await closedEvent(
      officer,
      '2026-11-03',
      { visit: [member] },
      'Клановый поход',
      'clan',
    )

    const summary = await activitySummary(deps, officer.actor, {})
    expect(summary.eventCount).toBe(1)
    expect(
      summary.items.find((row) => row.userId === member.user.id),
    ).toMatchObject({
      visited: 1,
      missed: 0,
      unmarked: 0,
      percent: 100,
    })

    const history = await activityHistory(deps, officer.actor, {})
    expect(new Set(history.items.map((row) => row.eventTitle))).toEqual(
      new Set(['Рейд PvP']),
    )
    const events = await activityEvents(deps, officer.actor, {})
    expect(events.items.map((row) => row.title)).toEqual(['Рейд PvP'])
    const event = await activityEvent(deps, officer.actor, { eventId: pvp.id })
    expect(event.counts).toEqual({
      visited: 1,
      missed: 0,
      unmarked: 1,
      total: 2,
    })
    await rejects(
      activityEvent(deps, officer.actor, { eventId: pve.id }),
      'not_found',
    )

    const memberActivity = await activityMember(deps, officer.actor, {
      userId: member.user.id,
    })
    expect(memberActivity.stats).toEqual({
      visited: 1,
      missed: 0,
      unmarked: 0,
      total: 1,
      percent: 100,
    })
    expect(memberActivity.items.map((row) => row.eventTitle)).toEqual([
      'Рейд PvP',
    ])
    const rating = await attendanceRating(deps, officer.actor)
    expect(
      rating.items.find((row) => row.userId === member.user.id),
    ).toMatchObject({
      visited: 1,
      leaderCount: 1,
    })
    const top = await monthTop(deps, officer.actor)
    expect(top.eventCount).toBe(1)
    expect(top.items.map((row) => row.gameNickname)).toEqual(['Анна'])

    await correctActivitySummary(deps, officer.actor, {
      userId: member.user.id,
      visited: 2,
      missed: 0,
      unmarked: 0,
    })
    const corrected = await activitySummary(deps, officer.actor, {})
    expect(
      corrected.items.find((row) => row.userId === member.user.id)?.visited,
    ).toBe(2)
  })

  it('counts completed recurring PvP events in activity', async () => {
    const officer = await roleActor('officer')
    const member = await roleActor('member', 'Анна')
    now = moscowToUtc('2026-11-16', '00:00')
    const recurring = await ensureWeeklyEvents(
      { ...deps, cronSecret: 'test-cron-secret' },
      GUEST,
      'test-cron-secret',
    )
    const eventId = recurring.created.find(
      (item) => item.preset === 'tv_sun_20',
    )!.eventId
    const { groups } = await createGroup(deps, officer.actor, {
      eventId,
      name: 'Пати',
    })
    await moveMember(deps, officer.actor, {
      eventId,
      userId: member.user.id,
      groupId: groups[0]!.id,
    })
    now = moscowToUtc('2026-11-22', '21:00')
    await closeEvent(deps, officer.actor, { id: eventId })

    const summary = await activitySummary(deps, officer.actor, {})
    expect(summary.eventCount).toBe(1)
    expect(
      summary.items.find((row) => row.userId === member.user.id),
    ).toMatchObject({ visited: 1, missed: 0, unmarked: 0 })
    expect((await activityEvents(deps, officer.actor, {})).items).toMatchObject(
      [{ id: eventId, title: 'ТВ' }],
    )
  })
})

describe('officer permissions', () => {
  it('requires the activity review permission for activity summaries', async () => {
    const officerUser = await createProfiledUser(db, 'officer', {
      officerPermissions: [],
    })
    const officer = await actorOf(db, officerUser.id)

    await rejects(activitySummary(deps, officer, {}), 'forbidden')
  })
})
