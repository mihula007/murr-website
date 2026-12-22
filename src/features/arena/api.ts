import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type { PvpFormat, PvpTournamentState } from '@contracts/pvp'
import type {
  ChannelRecipients,
  SendableChannel,
  SendAnnouncementResponse,
} from '@contracts/broadcasts'
import { callApi } from '@/lib/supabase/api'
import { errorMessage, type AppError } from '@/lib/errors'
import { toast } from '@/components/ui/toaster'
import { arenaKeys } from './query-keys'

import type { Database } from '../../../supabase/functions/_shared/db/database.types'
export type PvpTournament = Database['app']['Tables']['pvp_tournaments']['Row']
export type PvpTournamentListItem = PvpTournament & {
  registration_count: number
  current_user_registered: boolean
  registration_open: boolean
  registration_available: boolean
  current_user_can_cancel_registration: boolean
}
export type PvpTournamentDetails = PvpTournament & {
  registration_count: number
  registration_open: boolean
  current_user_registered: boolean
  current_user_can_cancel_registration: boolean
  has_started_match: boolean
}
export type PvpTournamentList = {
  items: PvpTournamentListItem[]
  nextCursor: string | null
}

export type PvpTournamentEntry = {
  id: string
  profile_id: string
  character_name: string
  nickname?: string
  character_class: string
  role_preference: string | null
  created_at: string
  pa: number | null
  pz: number | null
  bu: number | null
  hp: number | null
  bd: number | null
  mpi: number | null
  mpi_formula_version: string
}

export type ArenaBroadcastPreview = {
  channels: Record<SendableChannel, ChannelRecipients>
}

export function useArenaBroadcastPreview(tournamentId: string) {
  return useQuery({
    queryKey: ['arena', 'broadcast-preview', tournamentId],
    queryFn: () =>
      callApi<ArenaBroadcastPreview>('pvp/broadcast-preview', { tournamentId }),
    staleTime: 0,
  })
}

export function useArenaBroadcastSend(tournamentId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (channels: SendableChannel[]) =>
      callApi<SendAnnouncementResponse>('pvp/broadcast-send', {
        tournamentId,
        channels,
      }),
    onSuccess: async (result) => {
      toast(`Отправлено: ${result.sent}. Не доставлено: ${result.failed}`)
      await queryClient.invalidateQueries({
        queryKey: ['arena', 'broadcast-preview', tournamentId],
      })
    },
  })
}

export type PvpResponsibleManager = {
  id: string
  nickname: string
  role: 'admin' | 'master' | 'officer'
}

export function useArenaResponsibleManagers(enabled = true) {
  return useQuery({
    queryKey: ['arena', 'responsible-managers'],
    queryFn: () =>
      callApi<{
        items: PvpResponsibleManager[]
        currentProfileId: string
      }>('pvp/eligible-organizers'),
    enabled,
  })
}

export function useArenaTournaments(
  format: PvpFormat,
  states: PvpTournamentState[] = [],
) {
  return useInfiniteQuery({
    queryKey: arenaKeys.tournaments(format, states),
    queryFn: ({ pageParam }) =>
      callApi<PvpTournamentList>('pvp/tournaments', {
        format,
        states,
        cursor: pageParam,
        limit: 20,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  })
}

export function useArenaTournament(id: string) {
  return useQuery({
    queryKey: arenaKeys.tournament(id),
    queryFn: () =>
      callApi<PvpTournamentDetails>('pvp/tournament', { tournamentId: id }),
  })
}

export function useArenaEntries(id: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: arenaKeys.entries(id),
    queryFn: ({ pageParam }) =>
      callApi<{
        items: PvpTournamentEntry[]
        nextCursor: string | null
      }>('pvp/tournament-entries', {
        tournamentId: id,
        cursor: pageParam,
        limit: 50,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  })
}

export function useArenaTeams(id: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: arenaKeys.teams(id),
    queryFn: ({ pageParam }) =>
      callApi<{
        items: Array<Record<string, unknown>>
        nextCursor: string | null
      }>('pvp/tournament-teams', {
        tournamentId: id,
        cursor: pageParam,
        limit: 50,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  })
}

export function useArenaMatches(id: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: arenaKeys.matches(id),
    queryFn: ({ pageParam }) =>
      callApi<{
        items: Array<Record<string, unknown>>
        nextCursor: string | null
      }>('pvp/tournament-matches', {
        tournamentId: id,
        cursor: pageParam,
        limit: 50,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  })
}

export function useArenaMatch(matchId: string | null) {
  return useQuery({
    queryKey: arenaKeys.match(matchId ?? ''),
    queryFn: () => callApi<Record<string, unknown>>('pvp/match', { matchId }),
    enabled: Boolean(matchId),
  })
}

export function useArenaRewards(id: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: arenaKeys.rewards(id),
    queryFn: ({ pageParam }) =>
      callApi<{
        items: Array<Record<string, unknown>>
        nextCursor: string | null
      }>('pvp/tournament-rewards', {
        tournamentId: id,
        cursor: pageParam,
        limit: 50,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  })
}

export function useArenaRoster() {
  return useInfiniteQuery({
    queryKey: ['arena', 'judge-candidates'],
    queryFn: ({ pageParam }) =>
      callApi<{
        items: Array<{ id: string; gameNickname: string; role: string }>
        nextCursor: string | null
      }>('roster/page', { cursor: pageParam, search: '' }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  })
}

export function useArenaHallOfFame(format: 'all' | PvpFormat, enabled = true) {
  return useInfiniteQuery({
    queryKey: arenaKeys.hall(format),
    queryFn: ({ pageParam }) =>
      callApi<{
        items: PvpHallOfFameEntry[]
        nextCursor: string | null
      }>('pvp/hall-of-fame', { format, cursor: pageParam, limit: 50 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  })
}

export type PvpHallOfFameEntry = {
  id: string
  place: number
  team_name: string
  tournament_title: string
  format: PvpFormat
}

export function usePvpAction<TBody extends object, TResult = { ok: boolean }>(
  operation: string,
  tournamentId?: string,
  options: { waitForRefresh?: boolean } = {},
) {
  const queryClient = useQueryClient()
  const waitForRefresh = options.waitForRefresh ?? true
  return useMutation({
    mutationFn: (body: TBody) => callApi<TResult>(operation, body),
    onSuccess: async (_result, body) => {
      toast('Изменения сохранены')
      const refreshes = tournamentId
        ? [
            queryClient.invalidateQueries({
              queryKey: arenaKeys.tournament(tournamentId),
            }),
            queryClient.invalidateQueries({
              queryKey: ['arena', 'tournaments', '3x3'],
            }),
            queryClient.invalidateQueries({
              queryKey: ['arena', 'tournaments', '6x6'],
            }),
            queryClient.invalidateQueries({
              queryKey: arenaKeys.entries(tournamentId),
            }),
            queryClient.invalidateQueries({
              queryKey: arenaKeys.teams(tournamentId),
            }),
            queryClient.invalidateQueries({
              queryKey: arenaKeys.matches(tournamentId),
            }),
            queryClient.invalidateQueries({
              queryKey: arenaKeys.rewards(tournamentId),
            }),
            ...(typeof body === 'object' &&
            body !== null &&
            'matchId' in body &&
            typeof body.matchId === 'string'
              ? [
                  queryClient.invalidateQueries({
                    queryKey: arenaKeys.match(body.matchId),
                  }),
                ]
              : []),
          ]
        : [queryClient.invalidateQueries({ queryKey: arenaKeys.all })]
      if (tournamentId && operation === 'pvp/tournament-complete') {
        refreshes.push(
          queryClient.invalidateQueries({ queryKey: arenaKeys.all }),
        )
      }
      const refresh = Promise.all(refreshes)
      if (waitForRefresh) {
        await refresh
      } else {
        void refresh.catch(() => undefined)
      }
    },
    onError: (error) => toast(errorMessage((error as AppError).code)),
  })
}
