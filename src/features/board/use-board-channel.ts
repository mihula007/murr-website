import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  boardActionSchema,
  type BoardSessionState,
  type BoardCamera,
  type BoardChatMessage,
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
  sticky: boolean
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
  onDrawingDisabled,
}: {
  sessionId: string
  userId: string
  nickname: string
  enabled?: boolean
  showRemoteCursors?: boolean
  onDrawingDisabled?: () => void
}) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<BoardRealtimeStatus>('connecting')
  const [presence, setPresence] = useState<OnlineBoardMember[]>([])
  const [previews, setPreviews] = useState<Record<string, Preview>>({})
  const [cursors, setCursors] = useState<Record<string, Cursor>>({})
  const [stats, setStats] = useState(emptyStats)
  const [camera, setCamera] = useState<BoardCamera>({ zoom: 1, x: 0, y: 0 })
  const channelRef = useRef<ReturnType<typeof openBoardRealtime> | null>(null)
  const eventQueue = useRef(Promise.resolve())
  const sentTimes = useRef<number[]>([])
  const receivedTimes = useRef<number[]>([])
  const lastPreviewAt = useRef(0)
  const lastCursorAt = useRef(0)
  const connectedOnce = useRef(false)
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
    setCamera(snapshot.camera)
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
      if (!snapshot) {
        return
      }
      const activeSnapshot = snapshot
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
      if (event.event === 'drawing-permission') {
        if (typeof event.payload.allowMemberDrawing !== 'boolean') {
          return
        }
        queryClient.setQueryData<BoardSessionState>(
          boardKeys.state(sessionId),
          {
            ...snapshot,
            allowMemberDrawing: event.payload.allowMemberDrawing,
          },
        )
        if (!event.payload.allowMemberDrawing) {
          onDrawingDisabled?.()
          setPreviews((current) =>
            Object.fromEntries(
              Object.entries(current).filter(
                ([authorId]) => authorId === activeSnapshot.ownerId,
              ),
            ),
          )
        }
        return
      }
      if (event.event === 'camera') {
        const authorId = event.payload.authorId
        const value = event.payload.camera
        if (
          typeof authorId === 'string' &&
          snapshot.members.some((item) => item.userId === authorId) &&
          objectValue(value) &&
          typeof value.zoom === 'number' &&
          value.zoom >= 0.25 &&
          value.zoom <= 3 &&
          typeof value.x === 'number' &&
          Number.isFinite(value.x) &&
          Math.abs(value.x) <= 100_000 &&
          typeof value.y === 'number' &&
          Number.isFinite(value.y) &&
          Math.abs(value.y) <= 100_000
        ) {
          const nextCamera = { zoom: value.zoom, x: value.x, y: value.y }
          setCamera(nextCamera)
          queryClient.setQueryData<BoardSessionState>(
            boardKeys.state(sessionId),
            {
              ...snapshot,
              camera: nextCamera,
            },
          )
        }
        return
      }
      if (event.event === 'chat-message') {
        const value = event.payload.message
        if (!objectValue(value)) {
          return
        }
        const message = value as unknown as BoardChatMessage
        if (
          typeof message.id !== 'string' ||
          typeof message.authorId !== 'string' ||
          typeof message.authorNickname !== 'string' ||
          typeof message.message !== 'string' ||
          typeof message.createdAt !== 'string' ||
          !snapshot.members.some((item) => item.userId === message.authorId)
        ) {
          return
        }
        queryClient.setQueryData<{ items: BoardChatMessage[] }>(
          boardKeys.chat(sessionId),
          (current) => ({
            items: [
              ...(current?.items ?? []).filter(
                (item) => item.id !== message.id,
              ),
              message,
            ].slice(-100),
          }),
        )
        return
      }
      if (event.event === 'preview') {
        const authorId = event.payload.authorId
        if (typeof authorId === 'string' && event.payload.action === null) {
          setPreviews((current) => {
            const next = { ...current }
            delete next[authorId]
            return next
          })
          return
        }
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
              sticky: event.payload.sticky === true,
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
    [onDrawingDisabled, queryClient, refreshState, sessionId, userId],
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
        setPreviews((current) =>
          Object.fromEntries(
            Object.entries(current).filter(([userId]) => userId in state),
          ),
        )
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
          const reconnect = connectedOnce.current
          connectedOnce.current = true
          updateStats('sent', { event: 'presence', status: 'online' })
          void channel.track({ nickname, status: 'online' })
          eventQueue.current = eventQueue.current
            .then(async () => {
              const snapshot = await refreshState()
              if (alive) {
                publishPresence(presenceState, snapshot.members)
                if (reconnect) {
                  const chat = await boardApi.chatList(sessionId)
                  if (alive) {
                    queryClient.setQueryData(boardKeys.chat(sessionId), chat)
                  }
                }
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
            ([, value]) => value.sticky || value.updatedAt > staleAt,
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
    (
      action: Record<string, unknown> | null,
      drawingCount: number,
      options: { sticky?: boolean; force?: boolean } = {},
    ) => {
      const channel = channelRef.current
      if (!channel || status !== 'connected') {
        return false
      }
      const signature = JSON.stringify({ action, sticky: options.sticky })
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
        !options.force &&
        Date.now() - lastPreviewAt.current <
          previewIntervalMs(current.members.length, drawingCount)
      ) {
        return false
      }
      lastPreviewAt.current = Date.now()
      lastPreviewSignature.current = signature
      const payload = {
        authorId: userId,
        action,
        sticky: options.sticky === true,
      }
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

  const sendCamera = useCallback(
    (value: BoardCamera) => {
      const current = queryClient.getQueryData<BoardSessionState>(
        boardKeys.state(sessionId),
      )
      const channel = channelRef.current
      if (!current || !channel || status !== 'connected') {
        return false
      }
      const movers = Math.max(
        1,
        presence.filter(
          (member) => member.status === 'moving' || member.status === 'drawing',
        ).length,
      )
      const interval = previewIntervalMs(current.members.length, movers)
      if (Date.now() - lastPreviewAt.current < interval) {
        return false
      }
      lastPreviewAt.current = Date.now()
      updateStats('sent', { event: 'camera', camera: value })
      void channel.send('camera', { authorId: userId, camera: value })
      return true
    },
    [presence, queryClient, sessionId, status, updateStats, userId],
  )

  const updateCamera = useCallback(
    (value: BoardCamera) => {
      setCamera(value)
      queryClient.setQueryData<BoardSessionState>(
        boardKeys.state(sessionId),
        (state) => (state ? { ...state, camera: value } : state),
      )
      sendCamera(value)
    },
    [queryClient, sendCamera, sessionId],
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

  const setCameraMoving = useCallback(
    (moving: boolean) => {
      const channel = channelRef.current
      if (channel && status === 'connected') {
        updateStats('sent', {
          event: 'presence',
          status: moving ? 'moving' : 'online',
        })
        void channel.track({ nickname, status: moving ? 'moving' : 'online' })
      }
    },
    [nickname, status, updateStats],
  )

  return {
    status,
    camera,
    presence,
    previews,
    cursors: showRemoteCursors ? cursors : {},
    stats,
    sendPreview,
    sendCursor,
    sendCamera,
    updateCamera,
    setDrawing,
    setCameraMoving,
  }
}
