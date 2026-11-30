import type { AppDeps } from '../app.ts'
import { avatarUrls } from '../account/avatars.ts'
import { auditPerson, writeAudit } from '../audit/service.ts'
import type { Actor } from '../auth/actor.ts'
import {
  hasOfficerPermission,
  requireOfficerPermission,
} from '../officer-permissions/service.ts'
import {
  applyGroupTemplateSchema,
  createGroupSchema,
  GROUP_LIMITS,
  groupIdSchema,
  groupTemplateIdSchema,
  moveMemberSchema,
  renameGroupSchema,
  saveGroupTemplateSchema,
  setLeaderSchema,
  setGroupLockSchema,
  groupPoolPageRequestSchema,
  groupPoolCursorSchema,
  type GroupPoolPageResponse,
  type EventGroupsResponse,
  type GroupTemplateCatalogResponse,
  type GroupTemplate,
  type GroupTemplatesResponse,
} from '../contracts/groups.ts'
import { withTransaction, type Executor } from '../db/client.ts'
import { eventGroups, lockOpen } from '../events/service.ts'
import { eventRepository } from '../events/repository.ts'
import { ApiError } from '../http/errors.ts'
import { decodeCursor, splitPage } from '../http/cursor.ts'
import { parseBody } from '../http/validation.ts'
import { INTERNAL_ROLES } from '../membership.ts'
import { notify } from '../notifications/service.ts'
import { dispatchPushQueueAfterCommit } from '../push/service.ts'
import { groupRepository } from './repository.ts'

/*
 * Группы (пати) актуального события (GRP-01–16). Меняют офицер и
 * администратор. Каждая операция блокирует строку события `FOR UPDATE`:
 * изменения групп одного события идут по очереди (позиции не сталкиваются),
 * а закрытие, которое берёт ту же блокировку, видит окончательный состав.
 * Закрытые события доступны для ограниченных исправлений EVT-10.
 */

type EventRef = { id: string; title: string }

function eventTarget(id: string) {
  return { kind: 'event', id }
}

/**
 * Уведомления участнику о группе события (NTF-03): «добавлен в группу» и
 * «назначен пати-лидером». Источник — событие: перенос между группами и
 * повтор не создают второго уведомления; себе — не уведомляет (NTF-04).
 */
async function notifyGroup(
  tx: Executor,
  actorId: string,
  event: EventRef,
  kind: 'group_added' | 'group_leader',
  userId: string,
  groupName: string,
) {
  const target = { kind: 'event', id: event.id }
  await notify(tx, {
    recipientId: userId,
    actorId,
    kind,
    title:
      kind === 'group_added'
        ? 'Вы добавлены в группу'
        : 'Вы назначены пати-лидером',
    body: `${event.title} · ${groupName}`,
    target,
    source: target,
  })
}

const isInternal = (role: string | undefined) =>
  role !== undefined && (INTERNAL_ROLES as readonly string[]).includes(role)

const poolCursor = groupPoolCursorSchema

/** Курсорный свободный список актуального события с полными числами вкладок. */
export async function groupPoolPage(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<GroupPoolPageResponse> {
  const input = parseBody(groupPoolPageRequestSchema, body)
  const event = await eventRepository.find(deps.db, input.eventId)
  if (!event) {
    throw new ApiError('not_found')
  }
  const snapshotOnly = event.closed_at !== null
  if (snapshotOnly) {
    await requireOfficerPermission(deps, actor, 'events.correct_closed_groups')
    if (
      deps.now().getTime() >=
      new Date(event.closed_at!).getTime() + 86_400_000
    ) {
      throw new ApiError('state_conflict', {
        reason: 'correction_window_expired',
      })
    }
    if (!['visited', 'missed', 'unmarked'].includes(input.tab)) {
      throw new ApiError('validation_failed', { tab: 'invalid' })
    }
  } else {
    await requireOfficerPermission(deps, actor, 'events.view_full_roster')
    if (!['yes', 'no', 'maybe', 'none'].includes(input.tab)) {
      throw new ApiError('validation_failed', { tab: 'invalid' })
    }
  }
  const after = input.cursor ? decodeCursor(poolCursor, input.cursor) : null
  const [rows, counts] = await Promise.all([
    groupRepository.poolPage(deps.db, {
      eventId: input.eventId,
      roles: INTERNAL_ROLES,
      snapshotOnly,
      tab: input.tab,
      ...(input.classIds ? { classIds: input.classIds } : {}),
      sortBy: input.sortBy,
      direction: input.direction,
      after: after as [string | null, string, string] | null,
      limit: input.limit + 1,
    }),
    snapshotOnly
      ? groupRepository.closedPoolCounts(deps.db, input.eventId)
      : groupRepository.poolCounts(deps.db, input.eventId, INTERNAL_ROLES),
  ])
  const page = splitPage(rows, input.limit, (row) =>
    input.sortBy
      ? [
          row[input.sortBy] == null ? null : String(row[input.sortBy]),
          row.game_nickname,
          row.id,
        ]
      : [null, row.game_nickname, row.id],
  )
  const urls = await avatarUrls(
    deps.storage,
    page.rows.map((row) => row.avatar_path),
  )
  return {
    items: page.rows.map((row) => ({
      id: row.id,
      gameNickname: row.game_nickname,
      classId: row.class_id,
      className: row.class_name,
      avatarUrl: row.avatar_path ? (urls.get(row.avatar_path) ?? null) : null,
      pa: row.pa == null ? null : Number(row.pa),
      pz: row.pz == null ? null : Number(row.pz),
      bu: row.bu == null ? null : Number(row.bu),
      hp: row.hp == null ? null : Number(row.hp),
      bd: row.bd == null ? null : Number(row.bd),
      answer: (row.answer as 'yes' | 'no' | 'maybe' | null) ?? null,
      status: snapshotOnly
        ? (row.status as 'visited' | 'missed' | 'unmarked')
        : null,
    })),
    nextCursor: page.nextCursor,
    counts,
  }
}

async function groupsResponse(
  db: Executor,
  eventId: string,
): Promise<EventGroupsResponse> {
  return { groups: await eventGroups(db, eventId) }
}

/** Группа незакрытого события под блокировкой события. */
async function lockGroup(
  deps: AppDeps,
  tx: Executor,
  rights: GroupRights,
  manager: Awaited<ReturnType<typeof requireOfficerPermission>>,
  groupId: string,
) {
  const initial = await groupRepository.findGroup(tx, groupId)
  if (!initial) {
    throw new ApiError('not_found')
  }
  const event = await eventRepository.lock(tx, initial.event_id, 'update')
  if (!event) {
    throw new ApiError('not_found')
  }
  requireGroupEditing(rights, event, deps.now())
  // Группу могли удалить или закрыть, пока ждали блокировку события.
  const group = await groupRepository.findGroup(tx, groupId)
  if (!group) {
    throw new ApiError('not_found')
  }
  return { group, event, manager }
}

type GroupRights = { canManage: boolean; canCorrectClosed: boolean }

async function getGroupRights(
  deps: AppDeps,
  actor: Actor,
): Promise<GroupRights> {
  const canManage = await hasOfficerPermission(deps, actor, 'groups.manage')
  const canCorrectClosed = await hasOfficerPermission(
    deps,
    actor,
    'events.correct_closed_groups',
  )
  if (!canManage && !canCorrectClosed) {
    throw new ApiError('forbidden')
  }
  return { canManage, canCorrectClosed }
}

function requireGroupEditing(
  rights: GroupRights,
  event: { closed_at: string | null },
  now: Date,
) {
  if (!event.closed_at) {
    if (!rights.canManage) {
      throw new ApiError('forbidden')
    }
    return
  }
  if (!rights.canCorrectClosed) {
    throw new ApiError('forbidden')
  }
  if (now.getTime() >= new Date(event.closed_at).getTime() + 86_400_000) {
    throw new ApiError('state_conflict', {
      reason: 'correction_window_expired',
    })
  }
}

async function auditClosedCorrection(
  tx: Executor,
  manager: Awaited<ReturnType<typeof requireOfficerPermission>>,
  eventId: string,
  changed: string[],
) {
  await writeAudit(tx, {
    category: 'events',
    action: 'closed_group_corrected',
    summary: 'Исправление групп завершённого мероприятия',
    actor: auditPerson(manager),
    target: eventTarget(eventId),
    details: { event_id: eventId, changed_fields: changed },
  })
}

function requireUnlockedGroup(group: { is_locked: boolean }) {
  if (group.is_locked) {
    throw new ApiError('group_locked')
  }
}

/** Новая группа в конце списка (GRP-03). */
export async function createGroup(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<EventGroupsResponse> {
  const rights = await getGroupRights(deps, actor)
  const manager = rights.canManage
    ? await requireOfficerPermission(deps, actor, 'groups.manage')
    : await requireOfficerPermission(
        deps,
        actor,
        'events.correct_closed_groups',
      )
  const input = parseBody(createGroupSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const event = await eventRepository.lock(tx, input.eventId, 'update')
    if (!event) {
      throw new ApiError('not_found')
    }
    requireGroupEditing(rights, event, deps.now())
    if (
      (await groupRepository.countGroups(tx, input.eventId)) >=
      GROUP_LIMITS.groups
    ) {
      throw new ApiError('validation_failed', { limit: 'too_many' })
    }
    await groupRepository.createGroup(tx, {
      eventId: input.eventId,
      name: input.name,
    })
    if (event.closed_at) {
      await groupRepository.syncClosedAttendance(tx, event.id)
      await auditClosedCorrection(tx, manager, event.id, [
        `group_created:${input.name}`,
      ])
    }
    return groupsResponse(tx, input.eventId)
  })
}

/** Переименование группы (GRP-09). */
export async function renameGroup(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<EventGroupsResponse> {
  const rights = await getGroupRights(deps, actor)
  const manager = rights.canManage
    ? await requireOfficerPermission(deps, actor, 'groups.manage')
    : await requireOfficerPermission(
        deps,
        actor,
        'events.correct_closed_groups',
      )
  const input = parseBody(renameGroupSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const { group, event } = await lockGroup(
      deps,
      tx,
      rights,
      manager,
      input.groupId,
    )
    requireUnlockedGroup(group)
    await groupRepository.renameGroup(tx, group.id, input.name)
    if (event.closed_at) {
      await groupRepository.syncClosedAttendance(tx, event.id)
      await auditClosedCorrection(tx, manager, event.id, [
        `group_renamed:${group.name}:${input.name}`,
      ])
    }
    return groupsResponse(tx, group.event_id)
  })
}

/** Удаление группы: люди возвращаются в пул, ответы не меняются (GRP-09). */
export async function deleteGroup(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<EventGroupsResponse> {
  const rights = await getGroupRights(deps, actor)
  const manager = rights.canManage
    ? await requireOfficerPermission(deps, actor, 'groups.manage')
    : await requireOfficerPermission(
        deps,
        actor,
        'events.correct_closed_groups',
      )
  const { groupId } = parseBody(groupIdSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const { group, event } = await lockGroup(deps, tx, rights, manager, groupId)
    requireUnlockedGroup(group)
    await groupRepository.deleteGroup(tx, group.id)
    if (event.closed_at) {
      await groupRepository.syncClosedAttendance(tx, event.id)
      await auditClosedCorrection(tx, manager, event.id, [
        `group_deleted:${group.name}`,
      ])
    }
    return groupsResponse(tx, group.event_id)
  })
}

/**
 * Перенос участника (GRP-04–08): в группу на позицию, между группами,
 * внутри группы (порядок) или в пул. Назначить можно только текущий
 * состав с любым ответом или без (GRP-05); вернуть в пул — любого.
 * Лидерство сохраняется только при перестановке внутри той же группы.
 */
export async function moveMember(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<EventGroupsResponse> {
  const rights = await getGroupRights(deps, actor)
  const manager = rights.canManage
    ? await requireOfficerPermission(deps, actor, 'groups.manage')
    : await requireOfficerPermission(
        deps,
        actor,
        'events.correct_closed_groups',
      )
  const input = parseBody(moveMemberSchema, body)
  let closedCorrection = false
  const result = await withTransaction(deps.db, async (tx) => {
    const event = await eventRepository.lock(tx, input.eventId, 'update')
    if (!event) {
      throw new ApiError('not_found')
    }
    requireGroupEditing(rights, event, deps.now())
    closedCorrection = event.closed_at !== null
    const group =
      input.groupId === null
        ? null
        : await groupRepository.findGroup(tx, input.groupId)
    if (input.groupId !== null) {
      if (!group || group.event_id !== input.eventId) {
        throw new ApiError('not_found')
      }
      requireUnlockedGroup(group)
    }
    const current = await groupRepository.membership(
      tx,
      input.eventId,
      input.userId,
    )
    if (current) {
      const source = await groupRepository.findGroup(tx, current.group_id)
      if (source) {
        requireUnlockedGroup(source)
      }
    }
    if (input.groupId !== null && !current && event.closed_at) {
      if (
        !(await groupRepository.isAttendanceSnapshotMember(
          tx,
          input.eventId,
          input.userId,
        ))
      ) {
        throw new ApiError('validation_failed', {
          userId: 'not_attendee_at_close',
        })
      }
    } else if (input.groupId !== null && !current) {
      const roles = await groupRepository.rolesOf(tx, [input.userId])
      if (!isInternal(roles.get(input.userId))) {
        throw new ApiError('validation_failed', { userId: 'not_member' })
      }
    }
    if (current) {
      await groupRepository.removeMember(tx, input.eventId, input.userId)
      await groupRepository.shiftPositions(
        tx,
        current.group_id,
        current.position + 1,
        -1,
      )
    }
    if (input.groupId !== null) {
      const size = await groupRepository.groupSize(tx, input.groupId)
      const position = Math.min(input.position ?? size, size)
      await groupRepository.shiftPositions(tx, input.groupId, position, 1)
      await groupRepository.insertMember(tx, {
        eventId: input.eventId,
        groupId: input.groupId,
        userId: input.userId,
        position,
        isLeader: current?.group_id === input.groupId && current.is_leader,
      })
      if (!event.closed_at && !current && group) {
        await notifyGroup(
          tx,
          manager.userId,
          event,
          'group_added',
          input.userId,
          group.name,
        )
      }
    }
    if (event.closed_at) {
      await groupRepository.syncClosedAttendance(tx, input.eventId)
      await auditClosedCorrection(tx, manager, input.eventId, [
        `member_moved:${input.userId}:${current?.group_id ?? 'pool'}:${input.groupId ?? 'pool'}`,
      ])
    }
    return groupsResponse(tx, input.eventId)
  })
  if (!closedCorrection) {
    await dispatchPushQueueAfterCommit(deps)
  }
  return result
}

/** Лидер из участников этой группы или «Без лидера» (GRP-08). */
export async function setGroupLeader(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<EventGroupsResponse> {
  const rights = await getGroupRights(deps, actor)
  const manager = rights.canManage
    ? await requireOfficerPermission(deps, actor, 'groups.manage')
    : await requireOfficerPermission(
        deps,
        actor,
        'events.correct_closed_groups',
      )
  const input = parseBody(setLeaderSchema, body)
  let closedCorrection = false
  const result = await withTransaction(deps.db, async (tx) => {
    const { group, event } = await lockGroup(
      deps,
      tx,
      rights,
      manager,
      input.groupId,
    )
    closedCorrection = event.closed_at !== null
    requireUnlockedGroup(group)
    if (input.userId !== null) {
      const membership = await groupRepository.membership(
        tx,
        group.event_id,
        input.userId,
      )
      if (membership?.group_id !== group.id) {
        throw new ApiError('validation_failed', { userId: 'not_in_group' })
      }
    }
    const previousLeader = event.closed_at
      ? await groupRepository.leader(tx, group.id)
      : null
    await groupRepository.setLeader(tx, group.id, input.userId)
    if (input.userId !== null) {
      if (!event.closed_at) {
        await notifyGroup(
          tx,
          manager.userId,
          event,
          'group_leader',
          input.userId,
          group.name,
        )
      }
    }
    if (event.closed_at) {
      await groupRepository.syncClosedAttendance(tx, event.id)
      await auditClosedCorrection(tx, manager, event.id, [
        `leader_changed:${group.id}:${previousLeader ?? 'none'}:${input.userId ?? 'none'}`,
      ])
    }
    return groupsResponse(tx, group.event_id)
  })
  if (!closedCorrection) {
    await dispatchPushQueueAfterCommit(deps)
  }
  return result
}

/** Переключение общего замка группы (GRP-30), без аудита и уведомлений. */
export async function setGroupLocked(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<EventGroupsResponse> {
  await requireOfficerPermission(deps, actor, 'groups.manage')
  const input = parseBody(setGroupLockSchema, body)
  return withTransaction(deps.db, async (tx) => {
    const initial = await groupRepository.findGroup(tx, input.groupId)
    if (!initial) {
      throw new ApiError('not_found')
    }
    const event = await lockOpen(tx, initial.event_id, 'update')
    const group = await groupRepository.findGroup(tx, input.groupId)
    if (!group) {
      throw new ApiError('not_found')
    }
    if (event.closed_at) {
      throw new ApiError('state_conflict', { reason: 'group_lock_unchanged' })
    }
    await groupRepository.setGroupLock(tx, group.id, input.isLocked)
    return groupsResponse(tx, group.event_id)
  })
}

// --- Шаблоны групп: общая библиотека офицеров и администраторов ---

function templateTarget(id: string) {
  return { kind: 'group_template', id }
}

function toTemplate(
  row: { id: string; name: string; author_nickname: string | null },
  groups: Awaited<ReturnType<typeof groupRepository.templateGroups>>,
  members: Awaited<ReturnType<typeof groupRepository.templateMembers>>,
): GroupTemplate {
  return {
    id: row.id,
    name: row.name,
    createdBy: row.author_nickname
      ? { gameNickname: row.author_nickname }
      : null,
    groups: groups
      .filter((group) => group.template_id === row.id)
      .map((group) => ({
        name: group.name,
        members: members
          .filter(
            (member) =>
              member.group_id === group.id && isInternal(member.access_role),
          )
          .map((member) => ({
            userId: member.user_id,
            gameNickname: member.game_nickname,
            classId: member.class_id,
            className: member.class_name,
            pa: member.pa === null ? null : Number(member.pa),
            pz: member.pz === null ? null : Number(member.pz),
            bu: member.bu === null ? null : Number(member.bu),
            hp: member.hp === null ? null : Number(member.hp),
            bd: member.bd === null ? null : Number(member.bd),
            isLeader: member.is_leader,
          })),
      })),
  }
}

/** Шаблоны с группами и участниками; выбывшие из состава не показываются. */
async function loadTemplates(db: Executor): Promise<GroupTemplate[]> {
  const rows = await groupRepository.templates(db, GROUP_LIMITS.templates)
  const ids = rows.map((row) => row.id)
  const [groups, members] = await Promise.all([
    groupRepository.templateGroups(db, ids),
    groupRepository.templateMembers(db, ids),
  ])
  return rows.map((row) =>
    toTemplate(
      row,
      groups.filter((group) => group.template_id === row.id),
      members,
    ),
  )
}

export async function listGroupTemplates(
  deps: AppDeps,
  actor: Actor,
): Promise<GroupTemplatesResponse> {
  const canManageGroups = await hasOfficerPermission(
    deps,
    actor,
    'groups.manage',
  )
  const canManageTemplates = await hasOfficerPermission(
    deps,
    actor,
    'groups.templates',
  )
  if (!canManageGroups && !canManageTemplates) {
    throw new ApiError('forbidden')
  }
  return { items: await loadTemplates(deps.db) }
}

/** Краткий каталог для нового клиента без загрузки участников всех шаблонов. */
export async function listGroupTemplateCatalog(
  deps: AppDeps,
  actor: Actor,
): Promise<GroupTemplateCatalogResponse> {
  const canManageGroups = await hasOfficerPermission(
    deps,
    actor,
    'groups.manage',
  )
  const canManageTemplates = await hasOfficerPermission(
    deps,
    actor,
    'groups.templates',
  )
  if (!canManageGroups && !canManageTemplates) {
    throw new ApiError('forbidden')
  }
  const rows = await groupRepository.templates(deps.db, GROUP_LIMITS.templates)
  const ids = rows.map((row) => row.id)
  const [groupCounts, memberCounts] = await Promise.all([
    groupRepository.templateGroupCounts(deps.db, ids),
    groupRepository.templateMemberCounts(deps.db, ids),
  ])
  const groupsByTemplate = new Map(
    groupCounts.map((row) => [row.template_id, Number(row.count)]),
  )
  const membersByTemplate = new Map(
    memberCounts.map((row) => [row.template_id, Number(row.count)]),
  )
  return {
    items: rows.map((row) => ({
      id: row.id,
      name: row.name,
      createdBy: row.author_nickname
        ? { gameNickname: row.author_nickname }
        : null,
      groupCount: groupsByTemplate.get(row.id) ?? 0,
      memberCount: membersByTemplate.get(row.id) ?? 0,
    })),
  }
}

/** Полные сведения одного шаблона с характеристиками для редактора. */
export async function getGroupTemplate(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<GroupTemplate> {
  await requireOfficerPermission(deps, actor, 'groups.templates')
  const { id } = parseBody(groupTemplateIdSchema, body)
  const row = await groupRepository.template(deps.db, id)
  if (!row) {
    throw new ApiError('not_found')
  }
  const [groups, members] = await Promise.all([
    groupRepository.templateGroups(deps.db, [id]),
    groupRepository.templateMembers(deps.db, [id]),
  ])
  return toTemplate(row, groups, members)
}

/**
 * Шаблон из конструктора или из события (GRP-13, GRP-14): копия групп,
 * порядка и лидеров, а не ссылка на событие. Участники — только текущий
 * состав. Не больше 20 (GRP-12).
 */
export async function saveGroupTemplate(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<GroupTemplatesResponse> {
  const manager = await requireOfficerPermission(
    deps,
    actor,
    'groups.templates',
  )
  const input = parseBody(saveGroupTemplateSchema, body)
  const userIds = input.groups.flatMap((group) =>
    group.members.map((member) => member.userId),
  )
  await withTransaction(deps.db, async (tx) => {
    const roles = await groupRepository.rolesOf(tx, userIds)
    if (userIds.some((id) => !isInternal(roles.get(id)))) {
      throw new ApiError('validation_failed', { groups: 'not_member' })
    }
    let id = input.id
    let action = 'group_template_created'
    let summary = 'Создание шаблона групп'
    if (input.id) {
      const current = await groupRepository.lockTemplate(tx, input.id)
      if (!current) {
        throw new ApiError('not_found')
      }
      await groupRepository.updateTemplate(tx, {
        id: input.id,
        name: input.name,
        groups: input.groups,
      })
      action = 'group_template_updated'
      summary = 'Изменение шаблона групп'
    } else {
      await groupRepository.lockTemplates(tx)
      if (
        (await groupRepository.countTemplates(tx)) >= GROUP_LIMITS.templates
      ) {
        throw new ApiError('validation_failed', { limit: 'too_many' })
      }
      id = await groupRepository.createTemplate(tx, {
        name: input.name,
        createdBy: manager.userId,
        groups: input.groups,
      })
    }
    await writeAudit(tx, {
      category: 'events',
      action,
      summary,
      actor: auditPerson(manager),
      target: templateTarget(id!),
      details: { template_id: id!, title: input.name },
    })
  })
  return { items: await loadTemplates(deps.db) }
}

/** Любой шаблон общей библиотеки. */
export async function deleteGroupTemplate(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<GroupTemplatesResponse> {
  const manager = await requireOfficerPermission(
    deps,
    actor,
    'groups.templates',
  )
  const { id } = parseBody(groupTemplateIdSchema, body)
  await withTransaction(deps.db, async (tx) => {
    const deleted = await groupRepository.deleteTemplate(tx, id)
    if (!deleted) {
      throw new ApiError('not_found')
    }
    await writeAudit(tx, {
      category: 'events',
      action: 'group_template_deleted',
      summary: 'Удаление шаблона групп',
      actor: auditPerson(manager),
      target: templateTarget(id),
      details: { template_id: id, title: deleted.name },
    })
  })
  return { items: await loadTemplates(deps.db) }
}

/**
 * Применение шаблона (GRP-15): заменяет распределение актуального события.
 * Включаются только ответившие «Приду» из текущего состава; лидер — только
 * если сам попал в группу. Подтверждение замены — в интерфейсе.
 */
export async function applyGroupTemplate(
  deps: AppDeps,
  actor: Actor,
  body: unknown,
): Promise<EventGroupsResponse> {
  const manager = await requireOfficerPermission(deps, actor, 'groups.manage')
  const canCorrectClosed = await hasOfficerPermission(
    deps,
    actor,
    'events.correct_closed_groups',
  )
  const input = parseBody(applyGroupTemplateSchema, body)
  let closedCorrection = false
  const result = await withTransaction(deps.db, async (tx) => {
    const event = await eventRepository.lock(tx, input.eventId, 'update')
    if (!event) {
      throw new ApiError('not_found')
    }
    if (event.closed_at) {
      requireGroupEditing(
        { canManage: true, canCorrectClosed },
        event,
        deps.now(),
      )
    }
    closedCorrection = event.closed_at !== null
    if ((await groupRepository.lockedGroups(tx, input.eventId)).length > 0) {
      throw new ApiError('group_locked')
    }
    const template = (await loadTemplates(tx)).find(
      (item) => item.id === input.templateId,
    )
    if (!template) {
      throw new ApiError('not_found')
    }
    const coming = await groupRepository.yesAnswers(tx, input.eventId)
    const snapshot = event.closed_at
      ? await groupRepository.attendanceSnapshotUserIds(tx, input.eventId)
      : null
    const groups = template.groups.map((group) => ({
      name: group.name,
      members: group.members
        .filter(
          (member) =>
            coming.has(member.userId) &&
            (!snapshot || snapshot.has(member.userId)),
        )
        .map((member) => ({
          userId: member.userId,
          isLeader: member.isLeader,
        })),
    }))
    await groupRepository.deleteGroupsOf(tx, input.eventId)
    await groupRepository.insertGroups(tx, input.eventId, groups)
    if (!event.closed_at) {
      for (const group of groups) {
        for (const member of group.members) {
          await notifyGroup(
            tx,
            manager.userId,
            event,
            'group_added',
            member.userId,
            group.name,
          )
          if (member.isLeader) {
            await notifyGroup(
              tx,
              manager.userId,
              event,
              'group_leader',
              member.userId,
              group.name,
            )
          }
        }
      }
    }
    if (event.closed_at) {
      await groupRepository.syncClosedAttendance(tx, event.id)
      await auditClosedCorrection(tx, manager, event.id, [
        `template_applied:${template.name}`,
        ...groups.flatMap((group) => [
          `group:${group.name}`,
          ...group.members.map(
            (member) =>
              `assignment:${member.userId}:${member.isLeader ? 'leader' : 'member'}`,
          ),
        ]),
      ])
    }
    return groupsResponse(tx, input.eventId)
  })
  if (!closedCorrection) {
    await dispatchPushQueueAfterCommit(deps)
  }
  return result
}
