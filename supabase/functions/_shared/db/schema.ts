import type { ColumnType } from 'kysely'
import type { Database } from './database.types.ts'

type Generated = Database['app']['Tables']

/** Типы Kysely из сгенерированных Supabase-типов: Row/Insert/Update по колонкам. */
type KyselyTable<T extends Generated[keyof Generated]> = {
  [K in keyof T['Row']]: ColumnType<
    T['Row'][K],
    K extends keyof T['Insert'] ? T['Insert'][K] : never,
    K extends keyof T['Update'] ? T['Update'][K] : never
  >
}

/** Нужные сервисам поля auth.users (только чтение). */
type AuthUsersTable = {
  id: ColumnType<string, never, never>
  email: ColumnType<string | null, never, never>
  email_confirmed_at: ColumnType<string | null, never, never>
}

export type DB = {
  'app.character_classes': KyselyTable<Generated['character_classes']>
  'app.profiles': KyselyTable<Generated['profiles']>
  'app.character_stat_history': KyselyTable<Generated['character_stat_history']>
  'app.join_applications': KyselyTable<Generated['join_applications']>
  'app.kh_queue_entries': KyselyTable<Generated['kh_queue_entries']>
  'app.kh_queue_marks': KyselyTable<Generated['kh_queue_marks']>
  'app.kh_queue_rejoin_waitlist': KyselyTable<
    Generated['kh_queue_rejoin_waitlist']
  >
  'app.kh_queue_settings': KyselyTable<Generated['kh_queue_settings']>
  'app.kh_reward_history': KyselyTable<Generated['kh_reward_history']>
  'app.application_equipment_links': KyselyTable<
    Generated['application_equipment_links']
  >
  'app.audit_log': KyselyTable<Generated['audit_log']>
  'app.officer_permissions': KyselyTable<Generated['officer_permissions']>
  'app.activity_stat_adjustments': KyselyTable<
    Generated['activity_stat_adjustments']
  >
  'app.user_notifications': KyselyTable<Generated['user_notifications']>
  'app.push_preferences': KyselyTable<Generated['push_preferences']>
  'app.push_subscriptions': KyselyTable<Generated['push_subscriptions']>
  'app.push_outbox': KyselyTable<Generated['push_outbox']>
  'app.push_deliveries': KyselyTable<Generated['push_deliveries']>
  'app.votes': KyselyTable<Generated['votes']>
  'app.vote_options': KyselyTable<Generated['vote_options']>
  'app.vote_ballots': KyselyTable<Generated['vote_ballots']>
  'app.events': KyselyTable<Generated['events']>
  'app.event_attendance': KyselyTable<Generated['event_attendance']>
  'app.event_templates': KyselyTable<Generated['event_templates']>
  'app.event_groups': KyselyTable<Generated['event_groups']>
  'app.event_group_members': KyselyTable<Generated['event_group_members']>
  'app.group_templates': KyselyTable<Generated['group_templates']>
  'app.group_template_groups': KyselyTable<Generated['group_template_groups']>
  'app.group_template_members': KyselyTable<Generated['group_template_members']>
  'app.event_activity_records': KyselyTable<Generated['event_activity_records']>
  'app.publications': KyselyTable<Generated['publications']>
  'app.publication_attachments': KyselyTable<
    Generated['publication_attachments']
  >
  'app.market_listings': KyselyTable<Generated['market_listings']>
  'app.discussion_threads': KyselyTable<Generated['discussion_threads']>
  'app.discussion_messages': KyselyTable<Generated['discussion_messages']>
  'app.discussion_reactions': KyselyTable<Generated['discussion_reactions']>
  'app.discussion_reads': KyselyTable<Generated['discussion_reads']>
  'app.section_views': KyselyTable<Generated['section_views']>
  'app.pvp_tournaments': KyselyTable<Generated['pvp_tournaments']>
  'app.pvp_broadcast_messages': KyselyTable<Generated['pvp_broadcast_messages']>
  'app.pvp_mpi_formula_configs': KyselyTable<
    Generated['pvp_mpi_formula_configs']
  >
  'app.pvp_registrations': KyselyTable<Generated['pvp_registrations']>
  'app.pvp_teams': KyselyTable<Generated['pvp_teams']>
  'app.pvp_team_members': KyselyTable<Generated['pvp_team_members']>
  'app.pvp_team_requests': KyselyTable<Generated['pvp_team_requests']>
  'app.pvp_draft_picks': KyselyTable<Generated['pvp_draft_picks']>
  'app.pvp_matches': KyselyTable<Generated['pvp_matches']>
  'app.pvp_round_scores': KyselyTable<Generated['pvp_round_scores']>
  'app.pvp_match_lineups': KyselyTable<Generated['pvp_match_lineups']>
  'app.pvp_disputes': KyselyTable<Generated['pvp_disputes']>
  'app.pvp_rewards': KyselyTable<Generated['pvp_rewards']>
  'app.pvp_team_results': KyselyTable<Generated['pvp_team_results']>
  'app.pvp_player_results': KyselyTable<Generated['pvp_player_results']>
  'app.pvp_audit': KyselyTable<Generated['pvp_audit']>
  'app.broadcast_drafts': KyselyTable<Generated['broadcast_drafts']>
  'app.broadcast_templates': KyselyTable<Generated['broadcast_templates']>
  'app.board_sessions': KyselyTable<Generated['board_sessions']>
  'app.board_chat_messages': KyselyTable<Generated['board_chat_messages']>
  'app.board_members': KyselyTable<Generated['board_members']>
  'app.board_operations': KyselyTable<Generated['board_operations']>
  'app.board_backgrounds': KyselyTable<Generated['board_backgrounds']>
  'app.user_deletions': KyselyTable<Generated['user_deletions']>
  'app.telegram_links': KyselyTable<Generated['telegram_links']>
  'app.telegram_link_codes': KyselyTable<Generated['telegram_link_codes']>
  'app.telegram_announcements': KyselyTable<Generated['telegram_announcements']>
  'app.telegram_event_messages': KyselyTable<
    Generated['telegram_event_messages']
  >
  'app.telegram_vote_announcements': KyselyTable<
    Generated['telegram_vote_announcements']
  >
  'app.telegram_vote_messages': KyselyTable<Generated['telegram_vote_messages']>
  'app.max_links': KyselyTable<Generated['max_links']>
  'app.max_link_codes': KyselyTable<Generated['max_link_codes']>
  'app.max_announcements': KyselyTable<Generated['max_announcements']>
  'app.max_event_messages': KyselyTable<Generated['max_event_messages']>
  'app.max_vote_announcements': KyselyTable<Generated['max_vote_announcements']>
  'app.max_vote_messages': KyselyTable<Generated['max_vote_messages']>
  'app.vk_links': KyselyTable<Generated['vk_links']>
  'app.vk_link_codes': KyselyTable<Generated['vk_link_codes']>
  'app.vk_announcements': KyselyTable<Generated['vk_announcements']>
  'app.vk_event_messages': KyselyTable<Generated['vk_event_messages']>
  'app.vk_vote_announcements': KyselyTable<Generated['vk_vote_announcements']>
  'app.vk_vote_messages': KyselyTable<Generated['vk_vote_messages']>
  'auth.users': AuthUsersTable
}

export type ProfileRow = Database['app']['Tables']['profiles']['Row']
export type { AccessRole } from '../contracts/account.ts'
