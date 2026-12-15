import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type {
  KhEligibleMembersResponse,
  KhQueueAdd,
  KhQueueId,
  KhQueueMarksResponse,
  KhQueuePage,
  KhQueueSettingsResponse,
  KhQueuesResponse,
  KhHistoryColumnsResponse,
  KhRewardHistoryRow,
  KhSetMark,
} from '@contracts/kh'
import { KH_QUEUE_IDS } from '@contracts/kh'
import { callApi } from '@/lib/supabase/api'
import { toast } from '@/components/ui/toaster'
import {
  captureWindowScrollPosition,
  restoreWindowScrollPosition,
  type WindowScrollPosition,
} from './scroll-position'

type Cursors = Partial<Record<KhQueueId, string>>
type PageParam = Cursors | null
type HistoryData = Record<
  KhQueueId,
  { items: KhRewardHistoryRow[]; hasMore: boolean }
>

export function useKhQueues() {
  return useInfiniteQuery({
    queryKey: ['kh', 'queues'],
    queryFn: ({ pageParam }) =>
      callApi<KhQueuesResponse>('kh/queues', {
        ...(pageParam ? { cursors: pageParam } : {}),
      }),
    initialPageParam: null as PageParam,
    getNextPageParam: (last): PageParam | undefined => {
      const cursors: Cursors = {}
      for (const queueKey of KH_QUEUE_IDS) {
        const cursor = last.queues[queueKey].nextCursor
        if (cursor) {
          cursors[queueKey] = cursor
        }
      }
      return Object.keys(cursors).length ? cursors : undefined
    },
    select: (data) =>
      Object.fromEntries(
        KH_QUEUE_IDS.map((queueKey) => {
          const pages: KhQueuePage[] = data.pages.map(
            (page) => page.queues[queueKey],
          )
          return [
            queueKey,
            {
              items: pages.flatMap((page) => page.items),
              hasMore: pages.at(-1)?.nextCursor !== null,
            },
          ]
        }),
      ),
  })
}

function useKhAction(route: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { queueKey: KhQueueId; entryId?: string }) =>
      callApi(route, {
        queueKey: input.queueKey,
        ...(input.entryId ? { entryId: input.entryId } : {}),
      }),
    onMutate: async (input) => {
      const scrollPosition = captureWindowScrollPosition()
      await queryClient.cancelQueries({ queryKey: ['kh', 'settings'] })
      const previousSettings = queryClient.getQueryData<KhSettings>([
        'kh',
        'settings',
      ])
      if (
        previousSettings &&
        route === 'kh/join' &&
        previousSettings.limitedQueueKeys.includes(input.queueKey)
      ) {
        queryClient.setQueryData<KhSettings>(['kh', 'settings'], {
          ...previousSettings,
          activeQueueCount: Math.min(
            previousSettings.activeQueueCount + 1,
            previousSettings.maxActiveQueues,
          ),
        })
      } else if (
        previousSettings &&
        route === 'kh/leave' &&
        previousSettings.limitedQueueKeys.includes(input.queueKey)
      ) {
        queryClient.setQueryData<KhSettings>(['kh', 'settings'], {
          ...previousSettings,
          activeQueueCount: Math.max(previousSettings.activeQueueCount - 1, 0),
        })
      }
      return { scrollPosition, previousSettings }
    },
    onError: async (error, _input, context) => {
      if (context?.previousSettings) {
        queryClient.setQueryData(['kh', 'settings'], context.previousSettings)
      }
      if (route === 'kh/join' && error.code === 'state_conflict') {
        toast('Лимит очередей достигнут. Список обновлён.')
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['kh', 'queues'] }),
          queryClient.invalidateQueries({ queryKey: ['kh', 'settings'] }),
        ])
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['kh', 'queues'] }),
        queryClient.invalidateQueries({ queryKey: ['kh', 'settings'] }),
        queryClient.invalidateQueries({ queryKey: ['kh', 'marks'] }),
        ...(route === 'kh/issue'
          ? [
              queryClient.invalidateQueries({
                queryKey: ['kh', 'history-columns'],
              }),
            ]
          : []),
      ])
    },
    onSettled: (_data, _error, _input, context) =>
      restoreWindowScrollPosition(context?.scrollPosition),
  })
}

export function useJoinKhQueue() {
  return useKhAction('kh/join')
}

export function useLeaveKhQueue() {
  return useKhAction('kh/leave')
}

export function useIssueKhReward() {
  return useKhAction('kh/issue')
}

export function useKhEligibleMembers(search: string) {
  return useInfiniteQuery({
    queryKey: ['kh', 'eligible-members', search],
    queryFn: ({ pageParam }) =>
      callApi<KhEligibleMembersResponse>('kh/eligible-members', {
        search,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}

export function useAddKhQueueMember() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: KhQueueAdd) => callApi('kh/add', input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['kh', 'queues'] }),
        queryClient.invalidateQueries({ queryKey: ['kh', 'settings'] }),
        queryClient.invalidateQueries({ queryKey: ['kh', 'marks'] }),
      ])
    },
    onError: async (error) => {
      toast(
        error.code === 'state_conflict'
          ? 'Не удалось добавить участника: достигнут лимит или он уже в очереди. Список обновлён.'
          : 'Не удалось добавить участника. Список обновлён.',
      )
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['kh', 'queues'] }),
        queryClient.invalidateQueries({ queryKey: ['kh', 'settings'] }),
        queryClient.invalidateQueries({ queryKey: ['kh', 'marks'] }),
      ])
    },
  })
}

export function useKhMarks() {
  return useQuery({
    queryKey: ['kh', 'marks'],
    queryFn: () => callApi<KhQueueMarksResponse>('kh/marks-v2'),
  })
}

export function useSetKhMark() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: KhSetMark) => callApi('kh/set-mark', input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['kh', 'queues'] }),
        queryClient.invalidateQueries({ queryKey: ['kh', 'marks'] }),
      ])
    },
    onError: async () => {
      toast('Не удалось изменить отметку. Список обновлён.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['kh', 'queues'] }),
        queryClient.invalidateQueries({ queryKey: ['kh', 'marks'] }),
      ])
    },
  })
}

export function useKhQueueSettings() {
  return useQuery({
    queryKey: ['kh', 'settings'],
    queryFn: () => callApi<KhQueueSettingsResponse>('kh/settings-v2'),
  })
}

type KhSettings = KhQueueSettingsResponse
type KhQueuesCache = { pages: KhQueuesResponse[]; pageParams: unknown[] }

type KhSettingsMutationContext = {
  scrollPosition: WindowScrollPosition
  previousSettings: KhSettings | undefined
  previousQueues: KhQueuesCache | undefined
}

function useKhSettingsMutation(route: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: Record<string, unknown>) => callApi(route, input),
    onMutate: async (input) => {
      // Changing shared queue settings can alter column heights during refresh.
      // Keep the browser's natural scroll anchor instead of forcing the old
      // position back after the refreshed rows have shifted.
      const scrollPosition =
        route === 'kh/set-limit-v2' ? undefined : captureWindowScrollPosition()
      await queryClient.cancelQueries({ queryKey: ['kh', 'settings'] })
      await queryClient.cancelQueries({ queryKey: ['kh', 'queues'] })
      const previousSettings = queryClient.getQueryData<KhSettings>([
        'kh',
        'settings',
      ])
      const previousQueues = queryClient.getQueryData<KhQueuesCache>([
        'kh',
        'queues',
      ])
      if (
        previousSettings &&
        route === 'kh/set-limit-v2' &&
        typeof input.maxActiveQueues === 'number'
      ) {
        queryClient.setQueryData<KhSettings>(['kh', 'settings'], {
          ...previousSettings,
          maxActiveQueues: Math.min(
            input.maxActiveQueues,
            Array.isArray(input.limitedQueueKeys)
              ? input.limitedQueueKeys.length
              : previousSettings.limitedQueueKeys.length,
          ),
          ...(Array.isArray(input.limitedQueueKeys)
            ? {
                limitedQueueKeys: input.limitedQueueKeys as KhQueueId[],
              }
            : {}),
        })
      }
      if (
        previousQueues &&
        route === 'kh/set-repeat' &&
        typeof input.queueKey === 'string' &&
        typeof input.entryId === 'string' &&
        typeof input.autoRejoin === 'boolean' &&
        KH_QUEUE_IDS.includes(input.queueKey as KhQueueId)
      ) {
        const queueKey = input.queueKey as KhQueueId
        queryClient.setQueryData<KhQueuesCache>(['kh', 'queues'], (current) =>
          current
            ? {
                ...current,
                pages: current.pages.map((page) => ({
                  ...page,
                  queues: {
                    ...page.queues,
                    [queueKey]: {
                      ...page.queues[queueKey],
                      items: page.queues[queueKey].items.map((entry) =>
                        entry.id === input.entryId
                          ? {
                              ...entry,
                              autoRejoin: input.autoRejoin as boolean,
                            }
                          : entry,
                      ),
                    },
                  },
                })),
              }
            : current,
        )
      }
      return {
        scrollPosition,
        previousSettings,
        previousQueues,
      } satisfies KhSettingsMutationContext
    },
    onError: (_error, _input, context) => {
      if (context?.previousSettings) {
        queryClient.setQueryData(['kh', 'settings'], context.previousSettings)
      }
      if (context?.previousQueues) {
        queryClient.setQueryData(['kh', 'queues'], context.previousQueues)
      }
    },
    onSuccess: async (data, input) => {
      if (
        route === 'kh/set-limit-v2' &&
        typeof input.maxActiveQueues === 'number'
      ) {
        queryClient.setQueryData<KhSettings>(['kh', 'settings'], (current) =>
          current
            ? {
                ...current,
                ...(data as Partial<KhSettings>),
              }
            : current,
        )
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['kh', 'settings'] }),
        queryClient.invalidateQueries({ queryKey: ['kh', 'queues'] }),
        ...(route === 'kh/set-repeat'
          ? []
          : [queryClient.invalidateQueries({ queryKey: ['kh', 'marks'] })]),
      ])
    },
    onSettled: (_data, _error, _input, context) =>
      route === 'kh/set-limit-v2'
        ? undefined
        : restoreWindowScrollPosition(context?.scrollPosition),
  })
}

export function useSetKhQueueLimit() {
  return useKhSettingsMutation('kh/set-limit-v2')
}

export function useSetKhQueueRepeat() {
  return useKhSettingsMutation('kh/set-repeat')
}

export function useRemoveKhQueueEntry() {
  return useKhSettingsMutation('kh/remove')
}

export function useKhRewardHistoryColumns(dateFrom: string, dateTo: string) {
  return useInfiniteQuery({
    queryKey: ['kh', 'history-columns', dateFrom, dateTo],
    enabled: dateFrom <= dateTo,
    queryFn: ({ pageParam }) =>
      callApi<KhHistoryColumnsResponse>('kh/history-columns', {
        dateFrom,
        dateTo,
        ...(pageParam ? { cursors: pageParam } : {}),
      }),
    initialPageParam: null as PageParam,
    getNextPageParam: (last): PageParam | undefined => {
      const cursors: Cursors = {}
      for (const queueKey of KH_QUEUE_IDS) {
        const cursor = last.queues[queueKey].nextCursor
        if (cursor) {
          cursors[queueKey] = cursor
        }
      }
      return Object.keys(cursors).length ? cursors : undefined
    },
    select: (data): HistoryData =>
      Object.fromEntries(
        KH_QUEUE_IDS.map((queueKey) => {
          const pages = data.pages.map((page) => page.queues[queueKey])
          return [
            queueKey,
            {
              items: pages.flatMap((page) => page.items),
              hasMore: pages.at(-1)?.nextCursor !== null,
            },
          ]
        }),
      ) as HistoryData,
  })
}
