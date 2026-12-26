import {
  checkNickname,
  completeRegistration,
  createAvatarUpload,
  getMe,
  updateProfile,
} from './account/service.ts'
import {
  getAccount,
  listAccounts,
  restoreReader,
  setCharacterStat,
  setCharacterStats,
  setAccountProfile,
  setPassword,
  setRole,
} from './accounts/service.ts'
import { listAudit } from './audit/service.ts'
import { deleteAccount, pendingDeletions } from './deletion/service.ts'
import {
  decideApplication,
  getApplication,
  listApplications,
  resubmitApplication,
  submitApplicationToVote,
} from './applications/service.ts'
import { GUEST, loadActor } from './auth/actor.ts'
import {
  createAuthAdminGateway,
  type AuthAdminGateway,
} from './auth/admin-gateway.ts'
import {
  deleteBroadcastTemplate,
  deleteDraft,
  listBroadcastSubscriptions,
  listBroadcastTemplates,
  listDrafts,
  prefillBroadcast,
  saveBroadcastTemplate,
  saveDraft,
  sendAnnouncement,
  previewGroupBroadcast,
  sendGroupBroadcast,
  broadcastRecipients,
} from './broadcasts/service.ts'
import {
  previewPvpBroadcast,
  sendPvpBroadcast,
} from './pvp/broadcast-service.ts'
import {
  bearerToken,
  createTokenVerifier,
  type TokenVerifier,
} from './auth/token.ts'
import { listClasses } from './catalog/service.ts'
import { createDb, type Db } from './db/client.ts'
import {
  discussionChanges,
  editMessage,
  listDiscussion,
  markDiscussionRead,
  messageReaders,
  messageReactions,
  reactToMessage,
  sendMessage,
} from './discussions/service.ts'
import {
  closeEvent,
  createEvent,
  deleteEvent,
  deleteTemplate,
  ensureWeeklyEvents,
  getEvent,
  listEvents,
  listTemplates,
  respondToEvent,
  saveTemplate,
  templateNextDate,
  updateEvent,
} from './events/service.ts'
import {
  activityEvent,
  activityEvents,
  activityHistory,
  activityMember,
  activitySummary,
  attendanceRating,
  correctActivityRating,
  correctActivitySummary,
  monthTop,
} from './activity/service.ts'
import {
  applyGroupTemplate,
  createGroup,
  groupPoolPage,
  deleteGroup,
  deleteGroupTemplate,
  getGroupTemplate,
  listGroupTemplateCatalog,
  listGroupTemplates,
  moveMember,
  renameGroup,
  saveGroupTemplate,
  setGroupLeader,
  setGroupLocked,
} from './groups/service.ts'
import { createApiHandler, type Route } from './http/handler.ts'
import {
  listNotifications,
  markSectionSeen,
  notificationSummary,
  readAllNotifications,
  readNotification,
} from './notifications/service.ts'
import {
  deleteListing,
  getListing,
  listListings,
  saveListing,
  unpublishListing,
} from './market/service.ts'
import {
  createPublicationUpload,
  deletePublication,
  discardPublicationUploads,
  getPublication,
  listPublications,
  savePublication,
  unpublishPublication,
} from './publications/service.ts'
import {
  countRoster,
  listReaders,
  listRoster,
  listRosterPage,
  rosterStats,
} from './roster/service.ts'
import { listForgeCatalog } from './forge/service.ts'
import {
  boardCleanup,
  boardClear,
  boardCreate,
  boardFinish,
  boardBackgroundStart,
  boardBackgroundComplete,
  boardBackgroundRemove,
  boardHeartbeat,
  boardInviteRefresh,
  boardInviteRevoke,
  boardJoin,
  boardLeave,
  boardOperation,
  boardDrawingPermission,
  boardCamera,
  boardChatList,
  boardChatSend,
  boardSessions,
  boardState,
} from './board/service.ts'
import {
  issueKhReward,
  addKhQueueMember,
  khRewardHistoryColumns,
  joinKhQueue,
  leaveKhQueue,
  listKhQueues,
  listKhEligibleMembers,
  listKhQueueMarks,
  getKhQueueSettings,
  khRewardHistory,
  removeKhQueueEntry,
  setKhQueueLimit,
  setKhQueueMark,
  setKhQueueRepeat,
} from './kh/service.ts'
import {
  dynamicsAttendance,
  dynamicsProfile,
  dynamicsStats,
  recordWeeklyDynamicsCheckpoint,
} from './roster/dynamics-service.ts'
import { createStorageGateway, type StorageGateway } from './storage/gateway.ts'
import {
  listOfficerPermissions,
  saveOfficerPermissions,
} from './officer-permissions/service.ts'
import {
  createTelegramGateway,
  type TelegramGateway,
} from './telegram/gateway.ts'
import {
  handleTelegramWebhook,
  startTelegramLink,
  telegramStatus,
  unlinkTelegram,
} from './telegram/service.ts'
import { createMaxGateway, type MaxGateway } from './max/gateway.ts'
import {
  handleMaxWebhook,
  maxStatus,
  startMaxLink,
  unlinkMax,
} from './max/service.ts'
import { createVkGateway, type VkGateway } from './vk/gateway.ts'
import {
  handleVkWebhook,
  startVkLink,
  unlinkVk,
  vkStatus,
} from './vk/service.ts'
import type { VapidSettings } from './push/client.ts'
import {
  getPushPublicKey,
  getPushStatus,
  savePushPreferences,
  subscribePush,
  unsubscribePush,
} from './push/service.ts'
import {
  castBallot,
  closeVote,
  createVote,
  deleteVote,
  getVote,
  listVotes,
  updateVote,
} from './votes/service.ts'
import {
  applyPvpTeam,
  cancelPvpRegistration,
  createPvpTeam,
  createPvpTournament,
  deletePvpTournament,
  getPvpTournament,
  getPvpHallOfFame,
  getPvpPersonalHistory,
  getPvpPersonalMatches,
  getPvpJudgeMatches,
  listPvpTournamentEntries,
  listPvpTournamentTeams,
  listPvpTournamentMatches,
  listPvpTournamentRewards,
  listPvpDraftPool,
  completePvpTournament,
  updatePvpTournament,
  configurePvpRewards,
  issuePvpReward,
  confirmPvpRewardReceived,
  freezePvpMpiSnapshot,
  invitePvpTeamMember,
  leavePvpTeam,
  listPvpTournaments,
  listPvpResponsibleManagers,
  lockPvpTeamRoster,
  publishPvpTournament,
  previewPvpBalance,
  commitPvpBalance,
  startPvpDraft,
  pausePvpDraft,
  resumePvpDraft,
  pickPvpDraftPlayer,
  correctPvpDraftPick,
  autoPickPvpDrafts,
  previewPvpSchedule,
  generatePvpSchedule,
  selectPvpQualifiers,
  assignPvpJudge,
  setPvpMatchReady,
  startPvpMatch,
  recordPvpRound,
  undoPvpMatchWin,
  approvePvpMatch,
  openPvpDispute,
  resolvePvpDispute,
  correctPvpResult,
  getPvpMatch,
  removePvpRegistration,
  replaceLockedPvpMember,
  registerPvpPlayer,
  respondPvpTeamRequest,
  setPvpTeamReady,
  transferPvpCaptain,
  transitionPvpTournament,
} from './pvp/service.ts'

export type AppEnv = {
  dbUrl: string
  supabaseUrl: string
  apiKey: string
  serviceKey: string
  /** Секрет вызова выпуска постоянных событий по расписанию (Q-42). */
  cronSecret?: string | null
  /** Web Push включён только при полной VAPID-конфигурации (PWA-15). */
  pushSettings?: VapidSettings | null
  /** Telegram (этап 13); null — интеграция выключена. */
  telegram?: TelegramEnv | null
  /** MAX (этап 15); null — интеграция выключена. */
  max?: MaxEnv | null
  /** ВКонтакте (этап 16); null — интеграция выключена. */
  vk?: VkEnv | null
}

/** Настройки бота сообщества ВКонтакте (этап 16). */
export type VkEnv = {
  token: string
  groupId: number
  /** Короткий адрес сообщества для ссылки `vk.me`; null — `club<ID>`. */
  groupName: string | null
  callbackSecret: string
  siteUrl: string | null
  /** Фальшивый API в тестах; null — `https://api.vk.com/method`. */
  apiBase: string | null
}

/** ВКонтакте для сервисов: шлюз API и настройки сообщества (этап 16). */
export type VkDeps = {
  gateway: VkGateway
  groupId: number
  groupName: string
  callbackSecret: string
  siteUrl: string | null
}

/** Настройки бота MAX (этап 15). */
export type MaxEnv = {
  token: string
  botUsername: string
  webhookSecret: string
  siteUrl: string | null
  /** Фальшивый API в тестах; null — `https://platform-api.max.ru`. */
  apiBase: string | null
}

/** MAX для сервисов: шлюз Bot API и настройки бота (этап 15). */
export type MaxDeps = {
  gateway: MaxGateway
  botUsername: string
  webhookSecret: string
  siteUrl: string | null
}

export type TelegramEnv = {
  token: string
  botUsername: string
  webhookSecret: string
  /** Адрес сайта для ответов бота (TGM-09); без него — без ссылки. */
  siteUrl: string | null
  /** Ретранслятор или фальшивый Bot API; null — `https://api.telegram.org`. */
  apiBase: string | null
  /** Запросы к Bot API; без него — обычный `fetch`. */
  fetch?: typeof fetch
}

/** Telegram для сервисов: шлюз Bot API и настройки бота (этап 13). */
export type TelegramDeps = {
  gateway: TelegramGateway
  botUsername: string
  webhookSecret: string
  siteUrl: string | null
}

/**
 * Фоновая задача после ответа на запрос. В функции — `EdgeRuntime.waitUntil`;
 * по умолчанию (тесты Node) задача выполняется до ответа.
 */
export type Background = (task: () => Promise<void>) => Promise<void>

export type AppDeps = {
  db: Db
  storage: StorageGateway
  realtimeSend?: (input: {
    topic: string
    event: string
    payload: Record<string, string>
  }) => Promise<void>
  authAdmin: AuthAdminGateway
  now: () => Date
  /** null — выпуск по расписанию не принимается. */
  cronSecret?: string | null
  /** null или нет — Telegram не подключён (`telegram_unavailable`). */
  telegram?: TelegramDeps | null
  /** null или нет — MAX не подключён (`max_unavailable`). */
  max?: MaxDeps | null
  /** null или нет — ВКонтакте не подключён (`vk_unavailable`). */
  vk?: VkDeps | null
  background?: Background
  pushSettings?: VapidSettings | null
}

export function createRoutes(deps: AppDeps): Record<string, Route> {
  return {
    'board/sessions': ({ actor }) => boardSessions(deps, actor),
    'board/create': ({ actor, body }) => boardCreate(deps, actor, body),
    'board/join': ({ actor, body }) => boardJoin(deps, actor, body),
    'board/leave': ({ actor, body }) => boardLeave(deps, actor, body),
    'board/invite-refresh': ({ actor, body }) =>
      boardInviteRefresh(deps, actor, body),
    'board/invite-revoke': ({ actor, body }) =>
      boardInviteRevoke(deps, actor, body),
    'board/state': ({ actor, body }) => boardState(deps, actor, body),
    'board/operation': ({ actor, body }) => boardOperation(deps, actor, body),
    'board/drawing-permission': ({ actor, body }) =>
      boardDrawingPermission(deps, actor, body),
    'board/camera': ({ actor, body }) => boardCamera(deps, actor, body),
    'board/chat-list': ({ actor, body }) => boardChatList(deps, actor, body),
    'board/chat-send': ({ actor, body }) => boardChatSend(deps, actor, body),
    'board/clear': ({ actor, body }) => boardClear(deps, actor, body),
    'board/finish': ({ actor, body }) => boardFinish(deps, actor, body),
    'board/heartbeat': ({ actor, body }) => boardHeartbeat(deps, actor, body),
    'board/background-start': ({ actor, body }) =>
      boardBackgroundStart(deps, actor, body),
    'board/background-complete': ({ actor, body }) =>
      boardBackgroundComplete(deps, actor, body),
    'board/background-remove': ({ actor, body }) =>
      boardBackgroundRemove(deps, actor, body),
    'board/cleanup': ({ headers }) =>
      boardCleanup(deps, headers.get('x-cron-secret')),
    'catalog/classes': () => listClasses(deps.db),
    'account/check-nickname': ({ body }) => checkNickname(deps, body),
    'account/me': ({ actor }) => getMe(deps, actor),
    'account/avatar-upload': ({ actor, body }) =>
      createAvatarUpload(deps, actor, body),
    'account/complete-registration': ({ actor, body }) =>
      completeRegistration(deps, actor, body),
    'account/update-profile': ({ actor, body }) =>
      updateProfile(deps, actor, body),
    'applications/list': ({ actor, body }) =>
      listApplications(deps, actor, body),
    'applications/get': ({ actor, body }) => getApplication(deps, actor, body),
    'applications/decide': ({ actor, body }) =>
      decideApplication(deps, actor, body),
    'applications/resubmit': ({ actor, body }) =>
      resubmitApplication(deps, actor, body),
    'applications/submit-to-vote': ({ actor, body }) =>
      submitApplicationToVote(deps, actor, body),
    'votes/list': ({ actor, body }) => listVotes(deps, actor, body),
    'votes/get': ({ actor, body }) => getVote(deps, actor, body),
    'votes/create': ({ actor, body }) => createVote(deps, actor, body),
    'votes/update': ({ actor, body }) => updateVote(deps, actor, body),
    'votes/cast': ({ actor, body }) => castBallot(deps, actor, body),
    'votes/close': ({ actor, body }) => closeVote(deps, actor, body),
    'votes/delete': ({ actor, body }) => deleteVote(deps, actor, body),
    'events/list': ({ actor, body }) => listEvents(deps, actor, body),
    'events/get': ({ actor, body }) => getEvent(deps, actor, body),
    'events/create': ({ actor, body }) => createEvent(deps, actor, body),
    'events/update': ({ actor, body }) => updateEvent(deps, actor, body),
    'events/delete': ({ actor, body }) => deleteEvent(deps, actor, body),
    'events/respond': ({ actor, body }) => respondToEvent(deps, actor, body),
    'events/close': ({ actor, body }) => closeEvent(deps, actor, body),
    'events/ensure-weekly': ({ actor, headers }) =>
      ensureWeeklyEvents(deps, actor, headers.get('x-cron-secret')),
    'events/templates': ({ actor }) => listTemplates(deps, actor),
    'events/template-save': ({ actor, body }) =>
      saveTemplate(deps, actor, body),
    'events/template-delete': ({ actor, body }) =>
      deleteTemplate(deps, actor, body),
    'events/template-next': ({ actor, body }) =>
      templateNextDate(deps, actor, body),
    'pvp/tournaments': ({ actor, body }) =>
      listPvpTournaments(deps, actor, body),
    'pvp/eligible-organizers': ({ actor }) =>
      listPvpResponsibleManagers(deps, actor),
    'pvp/tournament': ({ actor, body }) => getPvpTournament(deps, actor, body),
    'pvp/tournament-create': ({ actor, body }) =>
      createPvpTournament(deps, actor, body),
    'pvp/tournament-delete': ({ actor, body }) =>
      deletePvpTournament(deps, actor, body),
    'pvp/tournament-update': ({ actor, body }) =>
      updatePvpTournament(deps, actor, body),
    'pvp/tournament-publish': ({ actor, body }) =>
      publishPvpTournament(deps, actor, body),
    'pvp/tournament-transition': ({ actor, body }) =>
      transitionPvpTournament(deps, actor, body),
    'pvp/tournament-complete': ({ actor, body }) =>
      completePvpTournament(deps, actor, body),
    'pvp/rewards-configure': ({ actor, body }) =>
      configurePvpRewards(deps, actor, body),
    'pvp/reward-issue': ({ actor, body }) => issuePvpReward(deps, actor, body),
    'pvp/reward-received': ({ actor, body }) =>
      confirmPvpRewardReceived(deps, actor, body),
    'pvp/hall-of-fame': ({ actor, body }) =>
      getPvpHallOfFame(deps, actor, body),
    'pvp/personal-history': ({ actor, body }) =>
      getPvpPersonalHistory(deps, actor, body),
    'pvp/personal-matches': ({ actor, body }) =>
      getPvpPersonalMatches(deps, actor, body),
    'pvp/judge-matches': ({ actor, body }) =>
      getPvpJudgeMatches(deps, actor, body),
    'pvp/tournament-entries': ({ actor, body }) =>
      listPvpTournamentEntries(deps, actor, body),
    'pvp/tournament-teams': ({ actor, body }) =>
      listPvpTournamentTeams(deps, actor, body),
    'pvp/tournament-matches': ({ actor, body }) =>
      listPvpTournamentMatches(deps, actor, body),
    'pvp/tournament-rewards': ({ actor, body }) =>
      listPvpTournamentRewards(deps, actor, body),
    'pvp/draft-pool': ({ actor, body }) => listPvpDraftPool(deps, actor, body),
    'pvp/mpi-freeze': ({ actor, body }) =>
      freezePvpMpiSnapshot(deps, actor, body),
    'pvp/balance-preview': ({ actor, body }) =>
      previewPvpBalance(deps, actor, body),
    'pvp/balance-commit': ({ actor, body }) =>
      commitPvpBalance(deps, actor, body),
    'pvp/draft-start': ({ actor, body }) => startPvpDraft(deps, actor, body),
    'pvp/draft-pause': ({ actor, body }) => pausePvpDraft(deps, actor, body),
    'pvp/draft-resume': ({ actor, body }) => resumePvpDraft(deps, actor, body),
    'pvp/draft-pick': ({ actor, body }) =>
      pickPvpDraftPlayer(deps, actor, body),
    'pvp/draft-correct-pick': ({ actor, body }) =>
      correctPvpDraftPick(deps, actor, body),
    'pvp/draft-auto-pick': ({ headers }) =>
      autoPickPvpDrafts(deps, headers.get('x-cron-secret')),
    'pvp/schedule-preview': ({ actor, body }) =>
      previewPvpSchedule(deps, actor, body),
    'pvp/schedule-generate': ({ actor, body }) =>
      generatePvpSchedule(deps, actor, body),
    'pvp/select-qualifiers': ({ actor, body }) =>
      selectPvpQualifiers(deps, actor, body),
    'pvp/match-assign-judge': ({ actor, body }) =>
      assignPvpJudge(deps, actor, body),
    'pvp/match': ({ actor, body }) => getPvpMatch(deps, actor, body),
    'pvp/match-ready': ({ actor, body }) => setPvpMatchReady(deps, actor, body),
    'pvp/match-start': ({ actor, body }) => startPvpMatch(deps, actor, body),
    'pvp/match-round': ({ actor, body }) => recordPvpRound(deps, actor, body),
    'pvp/match-round-undo': ({ actor, body }) =>
      undoPvpMatchWin(deps, actor, body),
    'pvp/match-approve': ({ actor, body }) =>
      approvePvpMatch(deps, actor, body),
    'pvp/match-dispute-open': ({ actor, body }) =>
      openPvpDispute(deps, actor, body),
    'pvp/match-dispute-resolve': ({ actor, body }) =>
      resolvePvpDispute(deps, actor, body),
    'pvp/match-result-correct': ({ actor, body }) =>
      correctPvpResult(deps, actor, body),
    'pvp/register': ({ actor, body }) => registerPvpPlayer(deps, actor, body),
    'pvp/cancel-registration': ({ actor, body }) =>
      cancelPvpRegistration(deps, actor, body),
    'pvp/broadcast-preview': ({ actor, body }) =>
      previewPvpBroadcast(deps, actor, body),
    'pvp/broadcast-send': ({ actor, body }) =>
      sendPvpBroadcast(deps, actor, body),
    'pvp/registration-remove': ({ actor, body }) =>
      removePvpRegistration(deps, actor, body),
    'pvp/team-create': ({ actor, body }) => createPvpTeam(deps, actor, body),
    'pvp/team-apply': ({ actor, body }) => applyPvpTeam(deps, actor, body),
    'pvp/team-invite': ({ actor, body }) =>
      invitePvpTeamMember(deps, actor, body),
    'pvp/team-request-respond': ({ actor, body }) =>
      respondPvpTeamRequest(deps, actor, body),
    'pvp/team-leave': ({ actor, body }) => leavePvpTeam(deps, actor, body),
    'pvp/team-ready': ({ actor, body }) => setPvpTeamReady(deps, actor, body),
    'pvp/team-transfer-captain': ({ actor, body }) =>
      transferPvpCaptain(deps, actor, body),
    'pvp/team-lock-roster': ({ actor, body }) =>
      lockPvpTeamRoster(deps, actor, body),
    'pvp/team-replace-locked-member': ({ actor, body }) =>
      replaceLockedPvpMember(deps, actor, body),
    'groups/create': ({ actor, body }) => createGroup(deps, actor, body),
    'groups/rename': ({ actor, body }) => renameGroup(deps, actor, body),
    'groups/delete': ({ actor, body }) => deleteGroup(deps, actor, body),
    'groups/move': ({ actor, body }) => moveMember(deps, actor, body),
    'groups/pool-page': ({ actor, body }) => groupPoolPage(deps, actor, body),
    'groups/set-leader': ({ actor, body }) => setGroupLeader(deps, actor, body),
    'groups/set-locked': ({ actor, body }) => setGroupLocked(deps, actor, body),
    'group-templates/list': ({ actor }) => listGroupTemplates(deps, actor),
    'group-templates/catalog': ({ actor }) =>
      listGroupTemplateCatalog(deps, actor),
    'group-templates/get': ({ actor, body }) =>
      getGroupTemplate(deps, actor, body),
    'group-templates/save': ({ actor, body }) =>
      saveGroupTemplate(deps, actor, body),
    'group-templates/delete': ({ actor, body }) =>
      deleteGroupTemplate(deps, actor, body),
    'group-templates/apply': ({ actor, body }) =>
      applyGroupTemplate(deps, actor, body),
    'activity/summary': ({ actor, body }) => activitySummary(deps, actor, body),
    'activity/history': ({ actor, body }) => activityHistory(deps, actor, body),
    'activity/events': ({ actor, body }) => activityEvents(deps, actor, body),
    'activity/event': ({ actor, body }) => activityEvent(deps, actor, body),
    'activity/member': ({ actor, body }) => activityMember(deps, actor, body),
    'activity/rating': ({ actor }) => attendanceRating(deps, actor),
    'activity/correct-rating': ({ actor, body }) =>
      correctActivityRating(deps, actor, body),
    'activity/correct-summary': ({ actor, body }) =>
      correctActivitySummary(deps, actor, body),
    'activity/month-top': ({ actor }) => monthTop(deps, actor),
    'publications/list': ({ actor, body }) =>
      listPublications(deps, actor, body),
    'publications/get': ({ actor, body }) => getPublication(deps, actor, body),
    'publications/upload-url': ({ actor, body }) =>
      createPublicationUpload(deps, actor, body),
    'publications/discard-uploads': ({ actor, body }) =>
      discardPublicationUploads(deps, actor, body),
    'publications/save': ({ actor, body }) =>
      savePublication(deps, actor, body),
    'publications/unpublish': ({ actor, body }) =>
      unpublishPublication(deps, actor, body),
    'publications/delete': ({ actor, body }) =>
      deletePublication(deps, actor, body),
    'market/list': ({ actor, body }) => listListings(deps, actor, body),
    'market/get': ({ actor, body }) => getListing(deps, actor, body),
    'market/save': ({ actor, body }) => saveListing(deps, actor, body),
    'market/unpublish': ({ actor, body }) =>
      unpublishListing(deps, actor, body),
    'market/delete': ({ actor, body }) => deleteListing(deps, actor, body),
    'discussions/list': ({ actor, body }) => listDiscussion(deps, actor, body),
    'discussions/changes': ({ actor, body }) =>
      discussionChanges(deps, actor, body),
    'discussions/send': ({ actor, body }) => sendMessage(deps, actor, body),
    'discussions/edit': ({ actor, body }) => editMessage(deps, actor, body),
    'discussions/react': ({ actor, body }) => reactToMessage(deps, actor, body),
    'discussions/mark-read': ({ actor, body }) =>
      markDiscussionRead(deps, actor, body),
    'discussions/readers': ({ actor, body }) =>
      messageReaders(deps, actor, body),
    'discussions/reactions': ({ actor, body }) =>
      messageReactions(deps, actor, body),
    'notifications/summary': ({ actor }) => notificationSummary(deps, actor),
    'notifications/list': ({ actor }) => listNotifications(deps, actor),
    'notifications/read': ({ actor, body }) =>
      readNotification(deps, actor, body),
    'notifications/read-all': ({ actor }) => readAllNotifications(deps, actor),
    'notifications/section-seen': ({ actor, body }) =>
      markSectionSeen(deps, actor, body),
    'push/status': ({ actor }) => getPushStatus(deps, actor),
    'push/subscribe': ({ actor, body }) => subscribePush(deps, actor, body),
    'push/preferences': ({ actor, body }) =>
      savePushPreferences(deps, actor, body),
    'push/unsubscribe': ({ actor, body }) => unsubscribePush(deps, actor, body),
    'push/public-key': ({ actor }) => getPushPublicKey(deps, actor),
    'roster/count': () => countRoster(deps),
    'roster/stats': ({ actor }) => rosterStats(deps, actor),
    'roster/list': ({ actor }) => listRoster(deps, actor),
    'roster/page': ({ actor, body }) => listRosterPage(deps, actor, body),
    'forge/catalog': ({ actor, body }) => listForgeCatalog(actor, body),
    'kh/queues': ({ actor, body }) => listKhQueues(deps, actor, body),
    'kh/eligible-members': ({ actor, body }) =>
      listKhEligibleMembers(deps, actor, body),
    'kh/add': ({ actor, body }) => addKhQueueMember(deps, actor, body),
    'kh/marks': ({ actor }) => listKhQueueMarks(deps, actor, true),
    'kh/marks-v2': ({ actor }) => listKhQueueMarks(deps, actor),
    'kh/set-mark': ({ actor, body }) => setKhQueueMark(deps, actor, body),
    'kh/history-columns': ({ actor, body }) =>
      khRewardHistoryColumns(deps, actor, body),
    'kh/settings': ({ actor }) => getKhQueueSettings(deps, actor, true),
    'kh/settings-v2': ({ actor }) => getKhQueueSettings(deps, actor),
    'kh/history': ({ actor, body }) => khRewardHistory(deps, actor, body),
    'kh/set-limit': ({ actor, body }) =>
      setKhQueueLimit(deps, actor, body, true),
    'kh/set-limit-v2': ({ actor, body }) => setKhQueueLimit(deps, actor, body),
    'kh/join': ({ actor, body }) => joinKhQueue(deps, actor, body),
    'kh/leave': ({ actor, body }) => leaveKhQueue(deps, actor, body),
    'kh/set-repeat': ({ actor, body }) => setKhQueueRepeat(deps, actor, body),
    'kh/remove': ({ actor, body }) => removeKhQueueEntry(deps, actor, body),
    'kh/issue': ({ actor, body }) => issueKhReward(deps, actor, body),
    'roster/dynamics/profile': ({ actor, body }) =>
      dynamicsProfile(deps, actor, body),
    'roster/dynamics/stats': ({ actor, body }) =>
      dynamicsStats(deps, actor, body),
    'roster/dynamics/attendance': ({ actor, body }) =>
      dynamicsAttendance(deps, actor, body),
    'roster/dynamics/checkpoint-weekly': ({ headers }) =>
      recordWeeklyDynamicsCheckpoint(deps, headers.get('x-cron-secret')),
    'roster/readers': ({ actor, body }) => listReaders(deps, actor, body),
    'accounts/list': ({ actor, body }) => listAccounts(deps, actor, body),
    'accounts/set-role': ({ actor, body }) => setRole(deps, actor, body),
    'accounts/set-character-stat': ({ actor, body }) =>
      setCharacterStat(deps, actor, body),
    'accounts/set-character-stats': ({ actor, body }) =>
      setCharacterStats(deps, actor, body),
    'accounts/set-profile': ({ actor, body }) =>
      setAccountProfile(deps, actor, body),
    'accounts/restore-reader': ({ actor, body }) =>
      restoreReader(deps, actor, body),
    'accounts/get': ({ actor, body }) => getAccount(deps, actor, body),
    'accounts/set-password': ({ actor, body }) =>
      setPassword(deps, actor, body),
    'accounts/delete': ({ actor, body }) => deleteAccount(deps, actor, body),
    'accounts/deletions': ({ actor }) => pendingDeletions(deps, actor),
    'officer-permissions/list': ({ actor }) =>
      listOfficerPermissions(deps, actor),
    'officer-permissions/save': ({ actor, body }) =>
      saveOfficerPermissions(deps, actor, body),
    'audit/list': ({ actor, body }) => listAudit(deps, actor, body),
    'broadcasts/prefill': ({ actor, body }) =>
      prefillBroadcast(deps, actor, body),
    'broadcasts/subscriptions': ({ actor, body }) =>
      listBroadcastSubscriptions(deps, actor, body),
    'broadcasts/drafts': ({ actor }) => listDrafts(deps, actor),
    'broadcasts/save-draft': ({ actor, body }) => saveDraft(deps, actor, body),
    'broadcasts/delete-draft': ({ actor, body }) =>
      deleteDraft(deps, actor, body),
    'broadcasts/templates': ({ actor }) => listBroadcastTemplates(deps, actor),
    'broadcasts/save-template': ({ actor, body }) =>
      saveBroadcastTemplate(deps, actor, body),
    'broadcasts/delete-template': ({ actor, body }) =>
      deleteBroadcastTemplate(deps, actor, body),
    'broadcasts/recipients': ({ actor, body }) =>
      broadcastRecipients(deps, actor, body),
    'broadcasts/send': ({ actor, body }) => sendAnnouncement(deps, actor, body),
    'broadcasts/groups-preview': ({ actor, body }) =>
      previewGroupBroadcast(deps, actor, body),
    'broadcasts/groups-send': ({ actor, body }) =>
      sendGroupBroadcast(deps, actor, body),
    'telegram/status': ({ actor }) => telegramStatus(deps, actor),
    'telegram/link-start': ({ actor }) => startTelegramLink(deps, actor),
    'telegram/unlink': ({ actor }) => unlinkTelegram(deps, actor),
    'telegram/webhook': ({ headers, body }) =>
      handleTelegramWebhook(deps, headers, body),
    'max/status': ({ actor }) => maxStatus(deps, actor),
    'max/link-start': ({ actor }) => startMaxLink(deps, actor),
    'max/unlink': ({ actor }) => unlinkMax(deps, actor),
    'max/webhook': ({ headers, body }) => handleMaxWebhook(deps, headers, body),
    'vk/status': ({ actor }) => vkStatus(deps, actor),
    'vk/link-start': ({ actor }) => startVkLink(deps, actor),
    'vk/unlink': ({ actor }) => unlinkVk(deps, actor),
    'vk/webhook': ({ body }) => handleVkWebhook(deps, body),
  }
}

export function createApp(
  env: AppEnv,
  overrides: { verifyToken?: TokenVerifier; background?: Background } = {},
) {
  const deps: AppDeps = {
    db: createDb(env.dbUrl),
    storage: createStorageGateway(env.supabaseUrl, env.serviceKey),
    realtimeSend: async ({ topic, event, payload }) => {
      const response = await fetch(
        `${env.supabaseUrl}/realtime/v1/api/broadcast`,
        {
          method: 'POST',
          headers: {
            apikey: env.serviceKey,
            Authorization: `Bearer ${env.serviceKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messages: [{ topic, event, payload, private: true }],
          }),
        },
      )
      if (!response.ok) {
        throw new Error(`Realtime broadcast ${response.status}`)
      }
    },
    authAdmin: createAuthAdminGateway(env.supabaseUrl, env.serviceKey),
    now: () => new Date(),
    cronSecret: env.cronSecret || null,
    pushSettings: env.pushSettings ?? null,
    telegram: env.telegram
      ? {
          gateway: createTelegramGateway({
            token: env.telegram.token,
            apiBase: env.telegram.apiBase,
            ...(env.telegram.fetch ? { fetch: env.telegram.fetch } : {}),
          }),
          botUsername: env.telegram.botUsername,
          webhookSecret: env.telegram.webhookSecret,
          siteUrl: env.telegram.siteUrl,
        }
      : null,
    max: env.max
      ? {
          gateway: createMaxGateway({
            token: env.max.token,
            apiBase: env.max.apiBase,
          }),
          botUsername: env.max.botUsername,
          webhookSecret: env.max.webhookSecret,
          siteUrl: env.max.siteUrl,
        }
      : null,
    vk: env.vk
      ? {
          gateway: createVkGateway({
            token: env.vk.token,
            groupId: env.vk.groupId,
            apiBase: env.vk.apiBase,
          }),
          groupId: env.vk.groupId,
          groupName: env.vk.groupName ?? `club${env.vk.groupId}`,
          callbackSecret: env.vk.callbackSecret,
          siteUrl: env.vk.siteUrl,
        }
      : null,
    ...(overrides.background ? { background: overrides.background } : {}),
  }
  const verifyToken =
    overrides.verifyToken ?? createTokenVerifier(env.supabaseUrl, env.apiKey)
  const handler = createApiHandler({
    routes: createRoutes(deps),
    resolveActor: async (request) => {
      const token = bearerToken(request)
      const userId = token ? await verifyToken(token) : null
      return userId ? loadActor(deps.db, userId) : GUEST
    },
  })
  return { handler, deps }
}
