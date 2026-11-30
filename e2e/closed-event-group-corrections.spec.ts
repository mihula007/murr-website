import { expect, test } from '@playwright/test'
import { accessToken, callApi, createMember, sql } from './supabase'

function futureMoscowDate(days: number) {
  return new Date(Date.now() + (3 + 24 * days) * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
}

test('E2E-19: отдельное право исправляет группы закрытого события только 24 часа', async () => {
  test.skip(
    test.info().project.name !== 'chromium',
    'Проверка серверного доступа',
  )
  test.setTimeout(120_000)

  const officer = await createMember('officer', {
    officerPermissions: [
      'events.manage',
      'groups.manage',
      'groups.templates',
      'events.close',
    ],
  })
  const participant = await createMember('member')
  const [officerToken, participantToken] = await Promise.all([
    accessToken(officer.email),
    accessToken(participant.email),
  ])
  const created = await callApi('events/create', officerToken, {
    title: `E2E исправление групп ${Date.now()}`,
    type: 'pve',
    date: futureMoscowDate(2),
    time: '20:00',
    description: 'Проверка правки после закрытия',
  })
  expect(created.status).toBe(200)
  const eventId = created.body.id as string
  expect(
    (
      await callApi('events/respond', participantToken, {
        eventId,
        answer: 'yes',
      })
    ).status,
  ).toBe(200)
  const first = await callApi('groups/create', officerToken, {
    eventId,
    name: 'Было',
  })
  const second = await callApi('groups/create', officerToken, {
    eventId,
    name: 'Стало',
  })
  const firstGroup = (first.body.groups as { id: string; name: string }[]).find(
    (group) => group.name === 'Было',
  )!
  const secondGroup = (
    second.body.groups as { id: string; name: string }[]
  ).find((group) => group.name === 'Стало')!
  const template = await callApi('group-templates/save', officerToken, {
    name: 'Исправленный состав',
    groups: [
      {
        name: 'Из шаблона',
        members: [{ userId: participant.id, isLeader: false }],
      },
    ],
  })
  expect(template.status).toBe(200)
  const templateId = (template.body.items as { id: string }[])[0]!.id
  expect(
    (
      await callApi('groups/move', officerToken, {
        eventId,
        userId: participant.id,
        groupId: firstGroup.id,
      })
    ).status,
  ).toBe(200)
  expect(
    (await callApi('events/close', officerToken, { id: eventId })).status,
  ).toBe(200)

  expect(
    (
      await callApi('groups/move', officerToken, {
        eventId,
        userId: participant.id,
        groupId: secondGroup.id,
      })
    ).status,
  ).toBe(403)
  await sql(
    (db) => db`insert into app.officer_permissions (officer_id, permission_code)
      values (${officer.id}, 'events.correct_closed_groups')`,
  )
  const notificationCount = async () => {
    const [row] = await sql(
      (db) => db<{ count: number }[]>`select count(*)::int as count
        from app.user_notifications where recipient_id = ${participant.id}`,
    )
    return row!.count
  }
  const beforeCorrection = await notificationCount()
  expect(
    (
      await callApi('groups/move', officerToken, {
        eventId,
        userId: participant.id,
        groupId: secondGroup.id,
      })
    ).status,
  ).toBe(200)
  const [record] = await sql(
    (db) => db<
      { status: string; group_name: string }[]
    >`select status, group_name
      from app.event_activity_records where event_id = ${eventId} and user_id = ${participant.id}`,
  )
  expect(record).toEqual({ status: 'visited', group_name: 'Стало' })
  expect(await notificationCount()).toBe(beforeCorrection)

  await sql(
    (db) => db`delete from app.officer_permissions
      where officer_id = ${officer.id} and permission_code = 'groups.manage'`,
  )
  expect(
    (
      await callApi('group-templates/apply', officerToken, {
        eventId,
        templateId,
      })
    ).status,
  ).toBe(403)
  await sql(
    (db) => db`insert into app.officer_permissions (officer_id, permission_code)
      values (${officer.id}, 'groups.manage')`,
  )
  expect(
    (
      await callApi('group-templates/apply', officerToken, {
        eventId,
        templateId,
      })
    ).status,
  ).toBe(200)

  await sql(
    (db) => db`update app.events
      set closed_at = now() - interval '25 hours' where id = ${eventId}`,
  )
  expect(
    (
      await callApi('groups/move', officerToken, {
        eventId,
        userId: participant.id,
        groupId: null,
      })
    ).status,
  ).toBe(409)
})
