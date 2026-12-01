import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  boardActionSchema,
  type BoardSessionState,
  type BoardPoint,
} from '@contracts/board'
import {
  openBoardRealtime,
  type BoardRealtimeEvent,
  type BoardRealtimeStatus,
} from '@/lib/supabase/board-realtime'
import { boardApi } from './board-api'
import { boardKeys } from './board-queries'
import { applyBoardOperation } from './sync'
import { resolveBoardPresence, type OnlineBoardMember } from './presence'
import {
  cursorIntervalMs,
  messageBytes,
  previewIntervalMs,
} from './realtime-activity'

type Preview = {
  userId: string
  action: Record<string, unknown>
  updatedAt: number
}
type Cursor = { userId: string; point: BoardPoint; updatedAt: number }
type DiagnosticStats = {
  sentMessages: number
  receivedMessages: number
  sentBytes: number
  receivedBytes: number
  sentPerSecond: number
  receivedPerSecond: number
}
const emptyStats: DiagnosticStats = {
  sentMessages: 0,
  receivedMessages: 0,
  sentBytes: 0,
  receivedBytes: 0,
  sentPerSecond: 0,
  receivedPerSecond: 0,
}
const objectValue = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

export function useBoardChannel({
  sessionId,
  userId,
  nickname,
  enabled = true,
  showRemoteCursors = true,
}: {
  sessionId: string
  userId: string
  nickname: string
  enabled?: boolean
  showRemoteCursors?: boolean
}) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<BoardRealtimeStatus>('connecting')
  const [presence, setPresence] = useState<OnlineBoardMember[]>([])
  const [previews, setPreviews] = useState<Record<string, Preview>>({})
  const [cursors, setCursors] = useState<Record<string, Cursor>>({})
  const [stats, setStats] = useState(emptyStats)
  const channelRef = useRef<ReturnType<typeof openBoardRealtime> | null>(null)
  const eventQueue = useRef(Promise.resolve())
  const sentTimes = useRef<number[]>([])
  const receivedTimes = useRef<number[]>([])
  const lastPreviewAt = useRef(0)
  const lastCursorAt = useRef(0)
  const lastPreviewSignature = useRef('')
  const showCursorsRef = useRef(showRemoteCursors)
  useEffect(() => {
    showCursorsRef.current = showRemoteCursors
  }, [showRemoteCursors])

  const updateStats = useCallback(
    (direction: 'sent' | 'received', value: unknown) => {
      if (!import.meta.env.DEV) {
        return
      }
      const bytes = messageBytes(value)
      const now = Date.now()
      const times =
        direction === 'sent' ? sentTimes.current : receivedTimes.current
      times.push(now)
      while (times.length && times[0]! < now - 10_000) {
        times.shift()
      }
      const rate = times.length / 10
      setStats((current) => ({
        ...current,
        [direction === 'sent' ? 'sentMessages' : 'receivedMessages']:
          current[direction === 'sent' ? 'sentMessages' : 'receivedMessages'] +
          1,
        [direction === 'sent' ? 'sentBytes' : 'receivedBytes']:
          current[direction === 'sent' ? 'sentBytes' : 'receivedBytes'] + bytes,
        [direction === 'sent' ? 'sentPerSecond' : 'receivedPerSecond']: rate,
      }))
    },
    [],
  )

  const publishPresence = useCallback(
    (
      state: Record<string, unknown[]>,
      members: Parameters<typeof resolveBoardPresence>[1],
    ) => {
      setPresence(resolveBoardPresence(state, members))
    },
    [],
  )

  const refreshState = useCallback(async () => {
    const snapshot = await queryClient.fetchQuery({
      queryKey: boardKeys.state(sessionId),
      queryFn: () => boardApi.state(sessionId),
      staleTime: 0,
    })
    queryClient.setQueryData(boardKeys.state(sessionId), snapshot)
    return snapshot
  }, [queryClient, sessionId])

  const applyIncoming = useCallback(
    async (event: BoardRealtimeEvent) => {
      if (event.event === 'access-revoked') {
        if (event.payload.userId === userId) {
          setStatus('disconnected')
          queryClient.removeQueries({ queryKey: boardKeys.state(sessionId) })
          await channelRef.current?.close()
        }
        return
      }
      let snapshot = queryClient.getQueryData<BoardSessionState>(
        boardKeys.state(sessionId),
      )
      if (!snapshot) {
        snapshot = await refreshState()
      }
      if (event.event === 'finished') {
        setStatus('disconnected')
        queryClient.removeQueries({ queryKey: boardKeys.state(sessionId) })
        await channelRef.current?.close()
        return
      }
      if (event.event === 'background') {
        const background = event.payload.background
        queryClient.setQueryData<BoardSessionState>(
          boardKeys.state(sessionId),
          {
            ...snapshot,
            background:
              background && typeof background === 'object'
                ? (background as BoardSessionState['background'])
                : null,
          },
        )
        return
      }
      if (event.event === 'preview') {
        const authorId = event.payload.authorId
        if (
          typeof authorId === 'string' &&
          snapshot.members.some((item) => item.userId === authorId) &&
          objectValue(event.payload.action)
        ) {
          setPreviews((current) => ({
            ...current,
            [authorId]: {
              userId: authorId,
              action: event.payload.action as Record<string, unknown>,
              updatedAt: Date.now(),
            },
          }))
        }
        return
      }
      if (event.event === 'cursor') {
        const authorId = event.payload.authorId
        const point = event.payload.point
        if (
          showCursorsRef.current &&
          typeof authorId === 'string' &&
          snapshot.members.some((item) => item.userId === authorId) &&
          objectValue(point) &&
          typeof point.x === 'number' &&
          typeof point.y === 'number'
        ) {
          setCursors((current) => ({
            ...current,
            [authorId]: {
              userId: authorId,
              point: { x: point.x as number, y: point.y as number },
              updatedAt: Date.now(),
            },
          }))
        }
        return
      }
      const version = Number(event.payload.version)
      if (!Number.isSafeInteger(version) || version <= snapshot.version) {
        return
      }
      if (version !== snapshot.version + 1) {
        snapshot = await refreshState()
        if (version <= snapshot.version || version !== snapshot.version + 1) {
          return
        }
      }
      let nextState = snapshot.state
      if (event.event === 'clear') {
        nextState = { elements: [], history: {} }
      } else {
        const authorId = event.payload.authorId
        const operationId = event.payload.operationId
        const action = boardActionSchema.safeParse(event.payload.action)
        if (
          typeof authorId !== 'string' ||
          typeof operationId !== 'string' ||
          !action.success ||
          !snapshot.members.some((item) => item.userId === authorId)
        ) {
          await refreshState()
          return
        }
        const operation = {
          operationId,
          version,
          authorId,
          action: action.data,
        }
        let reconciled = applyBoardOperation(snapshot, operation)
        if (reconciled.needsResync) {
          snapshot = await refreshState()
          if (version <= snapshot.version) {
            return
          }
          reconciled = applyBoardOperation(snapshot, operation)
          if (reconciled.needsResync) {
            return
          }
        }
        nextState = reconciled.state.state
      }
      queryClient.setQueryData<BoardSessionState>(boardKeys.state(sessionId), {
        ...snapshot,
        version,
        state: nextState,
      })
    },
    [queryClient, refreshState, sessionId, userId],
  )

  const enqueueEvent = useCallback(
    (event: BoardRealtimeEvent) => {
      eventQueue.current = eventQueue.current
        .then(() => applyIncoming(event))
        .catch(() => undefined)
    },
    [applyIncoming],
  )

  useEffect(() => {
    if (!enabled || !sessionId || !userId) {
      return
    }
    let alive = true
    let presenceState: Record<string, unknown[]> = {}
    const channel = openBoardRealtime(sessionId, userId, {
      onEvent: (event) => {
        updateStats('received', event)
        enqueueEvent(event)
      },
      onPresence: (state) => {
        updateStats('received', {
          event: 'presence',
          participants: Object.keys(state).length,
        })
        presenceState = state
        const snapshot = queryClient.getQueryData<BoardSessionState>(
          boardKeys.state(sessionId),
        )
        if (snapshot) {
          publishPresence(state, snapshot.members)
        }
      },
      onStatus: (nextStatus) => {
        setStatus(nextStatus)
        if (nextStatus === 'connected') {
          updateStats('sent', { event: 'presence', status: 'online' })
          void channel.track({ nickname, status: 'online' })
          eventQueue.current = eventQueue.current
            .then(async () => {
              const snapshot = await refreshState()
              if (alive) {
                publishPresence(presenceState, snapshot.members)
              }
            })
            .catch(() => undefined)
        }
      },
    })
    channelRef.current = channel
    return () => {
      alive = false
      channelRef.current = null
      void channel.untrack()
      void channel.close()
    }
  }, [
    enabled,
    enqueueEvent,
    nickname,
    publishPresence,
    queryClient,
    refreshState,
    sessionId,
    updateStats,
    userId,
  ])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const staleAt = Date.now() - 5000
      setPreviews((current) =>
        Object.fromEntries(
          Object.entries(current).filter(
            ([, value]) => value.updatedAt > staleAt,
          ),
        ),
      )
      setCursors((current) =>
        Object.fromEntries(
          Object.entries(current).filter(
            ([, value]) => value.updatedAt > staleAt,
          ),
        ),
      )
    }, 2500)
    return () => window.clearInterval(timer)
  }, [showRemoteCursors])

  useEffect(() => {
    if (!enabled || !sessionId || !userId || status !== 'connected') {
      return
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void boardApi.heartbeat([sessionId]).catch(() => undefined)
      }
    }, 5 * 60_000)
    return () => window.clearInterval(timer)
  }, [enabled, sessionId, status, userId])

  const sendPreview = useCallback(
    (action: Record<string, unknown>, drawingCount: number) => {
      const channel = channelRef.current
      if (!channel || status !== 'connected') {
        return false
      }
      const signature = JSON.stringify(action)
      if (signature === lastPreviewSignature.current) {
        return false
      }
      const current = queryClient.getQueryData<BoardSessionState>(
        boardKeys.state(sessionId),
      )
      if (!current) {
        return false
      }
      if (
        Date.now() - lastPreviewAt.current <
        previewIntervalMs(current.members.length, drawingCount)
      ) {
        return false
      }
      lastPreviewAt.current = Date.now()
      lastPreviewSignature.current = signature
      const payload = { authorId: userId, action }
      updateStats('sent', payload)
      void channel.send('preview', payload)
      return true
    },
    [queryClient, sessionId, status, updateStats, userId],
  )

  const sendCursor = useCallback(
    (point: BoardPoint) => {
      const channel = channelRef.current
      if (!channel || status !== 'connected' || !showRemoteCursors) {
        return false
      }
      const current = queryClient.getQueryData<BoardSessionState>(
        boardKeys.state(sessionId),
      )
      if (!current || current.members.length < 2) {
        return false
      }
      if (
        Date.now() - lastCursorAt.current <
        cursorIntervalMs(current.members.length)
      ) {
        return false
      }
      lastCursorAt.current = Date.now()
      const payload = { authorId: userId, point }
      updateStats('sent', payload)
      void channel.send('cursor', payload)
      return true
    },
    [queryClient, sessionId, showRemoteCursors, status, updateStats, userId],
  )

  const setDrawing = useCallback(
    (drawing: boolean) => {
      const channel = channelRef.current
      if (drawing) {
        lastPreviewSignature.current = ''
      }
      if (channel && status === 'connected') {
        updateStats('sent', {
          event: 'presence',
          status: drawing ? 'drawing' : 'online',
        })
        void channel.track({ nickname, status: drawing ? 'drawing' : 'online' })
      }
    },
    [nickname, status, updateStats],
  )

  return {
    status,
    presence,
    previews,
    cursors: showRemoteCursors ? cursors : {},
    stats,
    sendPreview,
    sendCursor,
    setDrawing,
  }
}
