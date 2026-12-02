import { createRoute, useNavigate, useRouter } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import { useForm } from '@tanstack/react-form'
import { z } from 'zod'
import {
  ArrowUpRight,
  Circle,
  Ellipse,
  Eraser,
  Hand,
  Map as MapIcon,
  Minus,
  Pencil,
  Redo2,
  Square,
  Trash,
  Type,
  Undo2,
} from 'lucide-react'
import { useAccess, hasRole, INTERNAL_ROLES, MANAGER_ROLES } from '@/app/access'
import { PageHeader } from '@/components/states/page-header'
import { LoadingState } from '@/components/states/loading-state'
import { ErrorState } from '@/components/states/error-state'
import { EmptyState } from '@/components/states/empty-state'
import { FormField, fieldError } from '@/components/form/form-field'
import { focusFirstInvalid } from '@/components/form/focus-first-invalid'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge, tileClass } from '@/components/ui/surfaces'
import { toast } from '@/components/ui/toaster'
import { useSession } from '@/features/auth/session'
import { RouteGate } from '@/components/route-gate'
import {
  useBoardSessions,
  useCreateBoardSession,
  useBoardDrawingPermission,
  useJoinBoardSession,
  useBoardState,
  useSaveBoardCamera,
  useBoardChat,
  useSendBoardChatMessage,
} from '@/features/board/board-queries'
import { useBoardChannel } from '@/features/board/use-board-channel'
import { boardApi } from '@/features/board/board-api'
import {
  drawBoard,
  drawBoardBackground,
  drawEraserPreview,
} from '@/features/board/render'
import {
  simplifyPoints,
  limitPoints,
  toBoardPoint,
  type BoardViewport,
} from '@/features/board/geometry'
import {
  exportBoardPng,
  toggleBoardFullscreen,
} from '@/features/board/export-png'
import { prepareBoardImage } from '@/features/board/images'
import {
  getBoardBackgroundImage,
  resizeBoardCanvas,
  type BoardBackgroundImage,
} from '@/features/board/background-render'
import { boardMapPresets, loadBoardMapFile } from '@/features/board/map-presets'
import { BoardTextDialog } from '@/features/board/board-text-dialog'
import { BoardChatPanel } from '@/features/board/board-chat-panel'
import { boardTextSize } from '@/features/board/board-text-size'
import {
  drawTextSelection,
  hitText,
  moveText,
  resizeText,
  type BoardTextAction,
} from '@/features/board/text-editing'
import { buildInviteUrl } from '@/features/board/invite-link'
import { formatDateTimeMsk } from '@/lib/format-date'
import { getBoardBackgroundUrl } from '@/lib/supabase/board-storage'
import {
  useBoardBackground,
  useRemoveBoardBackground,
} from '@/features/board/board-queries'
import {
  boardDrawActionSchema,
  BOARD_MAX_POINTS,
  type BoardAction,
  type BoardDrawAction,
  type BoardPoint,
} from '@contracts/board'
import { removeConfirmedPendingDrawings } from '@/features/board/pending-drawings'
import { rootRoute } from './root'

const boardTitle = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Обязательное поле')
    .max(80, 'Не более 80 символов'),
  allowMemberDrawing: z.boolean(),
})
const eraserWidth = (lineWidth: number) =>
  Math.min(64, Math.max(12, lineWidth * 3))

function BoardList() {
  const access = useAccess()
  const navigate = useNavigate()
  const query = useBoardSessions()
  const create = useCreateBoardSession()
  const form = useForm({
    defaultValues: { title: '', allowMemberDrawing: false },
    validators: { onChange: boardTitle },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      try {
        const result = await create.mutateAsync(value)
        await navigate({
          to: '/clan/board/$id',
          params: { id: result.session.id },
        })
      } catch {
        toast.error('Не удалось создать доску. Попробуйте ещё раз.')
      }
    },
  })
  return (
    <main className="mx-auto grid w-full max-w-6xl gap-6 p-4 sm:p-6">
      <PageHeader
        title="Доска"
        description="Тактические схемы и планы клана. Доски доступны только участникам, которых пригласили."
      />
      {access.hasOfficerPermission('board.create') && (
        <form
          noValidate
          className={`${tileClass} grid gap-3 sm:grid-cols-[1fr_auto]`}
          onSubmit={(event) => {
            event.preventDefault()
            void form.handleSubmit()
          }}
        >
          <form.Field name="title">
            {(field) => (
              <FormField
                id="board-title"
                label="Название сеанса"
                error={fieldError(field.state.meta, false)}
              >
                <Input
                  id="board-title"
                  value={field.state.value}
                  maxLength={80}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  placeholder="Например, Осада вечером"
                />
              </FormField>
            )}
          </form.Field>
          <form.Field name="allowMemberDrawing">
            {(field) => (
              <div className="sm:col-span-2">
                <label className="flex min-h-14 items-start gap-3 rounded-lg border border-border bg-surface-inset px-3.5 py-3 text-sm text-foreground">
                  <input
                    id="board-allow-member-drawing"
                    type="checkbox"
                    checked={field.state.value}
                    onChange={(event) =>
                      field.handleChange(event.currentTarget.checked)
                    }
                    className="mt-0.5 size-4 flex-none accent-primary"
                  />
                  <span>Разрешить участникам рисовать в этом сеансе</span>
                </label>
                <p className="mt-1 px-1 text-xs text-muted-foreground">
                  Если выключено, приглашённые участники смогут только
                  просматривать доску.
                </p>
              </div>
            )}
          </form.Field>
          <Button
            type="submit"
            disabled={create.isPending}
            className="self-end sm:col-span-2 sm:justify-self-end"
          >
            Создать доску
          </Button>
        </form>
      )}
      {query.isPending ? (
        <LoadingState label="Загружаем доски…" />
      ) : query.isError ? (
        <ErrorState
          message="Не удалось загрузить список досок."
          onRetry={() => void query.refetch()}
        />
      ) : query.data.items.length === 0 ? (
        <EmptyState
          title="Активных досок пока нет"
          description="Офицер может создать доску и пригласить участников."
        />
      ) : (
        <div className="grid gap-3">
          {query.data.items.map((item) => (
            <button
              key={item.id}
              className={`${tileClass} flex flex-wrap items-center justify-between gap-3 text-left`}
              onClick={() =>
                void navigate({
                  to: '/clan/board/$id',
                  params: { id: item.id },
                })
              }
            >
              <span>
                <span className="block font-semibold">{item.title}</span>
                <span className="text-sm text-muted-foreground">
                  Создал: {item.ownerNickname} · завершится{' '}
                  {formatDateTimeMsk(item.expiresAt)}
                </span>
              </span>
              <Badge>{item.isOwner ? 'Вы владелец' : 'Участник'}</Badge>
            </button>
          ))}
        </div>
      )}
    </main>
  )
}

function BoardListRoute() {
  return (
    <RouteGate roles={MANAGER_ROLES}>
      <BoardList />
    </RouteGate>
  )
}

function BoardRoom() {
  const { id } = boardRoomRoute.useParams()
  const search = boardRoomRoute.useSearch()
  const router = useRouter()
  const navigate = useNavigate()
  const auth = useSession()
  const userId = auth.session?.user.id
  const access = useAccess()
  const [showCursors, setShowCursors] = useState(true)
  const [canvasWidth, setCanvasWidth] = useState(0)
  const join = useJoinBoardSession()
  const drawingPermission = useBoardDrawingPermission(id)
  const joined = useRef(false)
  const state = useBoardState(
    id,
    Boolean(userId) && !join.isPending && !search.invite,
  )
  const chat = useBoardChat(id, Boolean(userId && state.data))
  const sendChat = useSendBoardChatMessage(id)
  const hasDrawingAccess = Boolean(
    state.data &&
    (state.data.ownerId === userId || state.data.allowMemberDrawing),
  )
  const [textPlacement, setTextPlacement] = useState<{
    at: BoardPoint
    color: string
    size: number
  } | null>(null)
  const [textDraft, setTextDraft] = useState<{
    action: BoardTextAction
    operationId: string
  } | null>(null)
  const textDraftRef = useRef<typeof textDraft>(null)
  const setDraft = (draft: typeof textDraft) => {
    textDraftRef.current = draft
    setTextDraft(draft)
  }
  const clearTextDraft = useCallback(() => {
    textDraftRef.current = null
    setTextDraft(null)
    setTextPlacement(null)
  }, [])
  const refreshState = state.refetch
  const channel = useBoardChannel({
    sessionId: id,
    userId: userId ?? '',
    nickname:
      state.data?.members.find((member) => member.userId === userId)
        ?.nickname ?? 'Участник',
    enabled: Boolean(state.data && userId),
    showRemoteCursors: showCursors,
    onDrawingDisabled: clearTextDraft,
  })
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const backgroundCanvasRef = useRef<HTMLCanvasElement>(null)
  const previewCanvasRef = useRef<HTMLCanvasElement>(null)
  const backgroundImageRef = useRef<BoardBackgroundImage | null>(null)
  const shellRef = useRef<HTMLElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const background = useBoardBackground(id)
  const removeBackground = useRemoveBoardBackground(id)
  const saveCamera = useSaveBoardCamera(id)
  const persistCamera = saveCamera.mutateAsync
  const zoom = channel.camera.zoom
  const pan = channel.camera
  const updateChannelCamera = channel.updateCamera
  const cameraSaveTimer = useRef<number | null>(null)
  const scheduleCameraSave = useCallback(
    (camera: { zoom: number; x: number; y: number }) => {
      if (cameraSaveTimer.current !== null) {
        window.clearTimeout(cameraSaveTimer.current)
      }
      cameraSaveTimer.current = window.setTimeout(() => {
        cameraSaveTimer.current = null
        void persistCamera(camera).catch(() => {
          toast.error('Не удалось синхронизировать положение карты.')
        })
      }, 500)
    },
    [persistCamera],
  )
  const saveCameraNow = useCallback(
    (camera: { zoom: number; x: number; y: number }) => {
      if (cameraSaveTimer.current !== null) {
        window.clearTimeout(cameraSaveTimer.current)
        cameraSaveTimer.current = null
      }
      void persistCamera(camera).catch(() => {
        toast.error('Не удалось синхронизировать положение карты.')
      })
    },
    [persistCamera],
  )
  const setSharedCamera = useCallback(
    (
      camera: { zoom: number; x: number; y: number },
      persistImmediately = false,
    ) => {
      updateChannelCamera(camera)
      if (persistImmediately) {
        saveCameraNow(camera)
      } else {
        scheduleCameraSave(camera)
      }
    },
    [saveCameraNow, scheduleCameraSave, updateChannelCamera],
  )
  useEffect(
    () => () => {
      if (cameraSaveTimer.current !== null) {
        window.clearTimeout(cameraSaveTimer.current)
      }
    },
    [],
  )
  const [tool, setTool] = useState<
    | 'stroke'
    | 'arrow'
    | 'line'
    | 'rectangle'
    | 'ellipse'
    | 'circle'
    | 'text'
    | 'eraser'
    | 'hand'
  >('stroke')
  const [color, setColor] = useState('#e84b3c')
  const [width, setWidth] = useState(4)
  const channelStatus = channel.status
  const presenceCount = channel.presence.length
  const sendPreview = channel.sendPreview
  useEffect(() => {
    const draft = textDraftRef.current
    if (draft && channelStatus === 'connected') {
      sendPreview(draft.action, 1, { sticky: true, force: true })
    }
  }, [presenceCount, sendPreview, channelStatus])
  const handStart = useRef<{
    x: number
    y: number
    pan: { x: number; y: number }
  } | null>(null)
  const drawing = useRef<{
    from: { x: number; y: number }
    points: { x: number; y: number }[]
  } | null>(null)
  const textGesture = useRef<{
    mode: 'move' | 'resize'
    start: BoardPoint
    original: BoardTextAction
  } | null>(null)
  const pendingDrawings = useRef(new Map<string, BoardDrawAction>())
  const paintPreview = useRef<() => void>(() => undefined)
  useEffect(() => {
    const canvas = previewCanvasRef.current
    if (!canvas) {
      return
    }
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      if (width) {
        setCanvasWidth(width)
      }
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (auth.status === 'signedOut') {
      void navigate({
        to: '/login',
        search: {
          returnTo: `/clan/board/${id}${search.invite ? `?invite=${encodeURIComponent(search.invite)}` : ''}`,
        },
      })
      return
    }
    if (search.invite && !joined.current) {
      joined.current = true
      void join
        .mutateAsync({ sessionId: id, inviteToken: search.invite })
        .then(() => {
          router.history.replace(`/clan/board/${id}`)
        })
        .catch(() =>
          toast.error('Ссылка недействительна или доступ к доске закрыт.'),
        )
    }
  }, [auth.status, id, join, navigate, router.history, search.invite])
  useEffect(() => {
    const canvas = canvasRef.current
    const backgroundCanvas = backgroundCanvasRef.current
    const previewCanvas = previewCanvasRef.current
    const snapshot = state.data
    if (!canvas || !backgroundCanvas || !previewCanvas || !snapshot) {
      return
    }
    const box = canvas.getBoundingClientRect()
    const ratio = window.devicePixelRatio || 1
    const renderWidth = Math.max(1, Math.round(box.width * ratio))
    const renderHeight = Math.max(1, Math.round(box.height * ratio))
    resizeBoardCanvas(canvas, renderWidth, renderHeight)
    resizeBoardCanvas(backgroundCanvas, renderWidth, renderHeight)
    resizeBoardCanvas(previewCanvas, renderWidth, renderHeight)
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return
    }
    const scale = Math.min(box.width / 1920, box.height / 1080) * zoom
    const viewport = {
      width: box.width,
      height: box.height,
      scale,
      panX: (box.width - 1920 * scale) / 2 + pan.x * scale,
      panY: (box.height - 1080 * scale) / 2 + pan.y * scale,
    }
    const renderViewport = {
      width: box.width * ratio,
      height: box.height * ratio,
      scale: viewport.scale * ratio,
      panX: viewport.panX * ratio,
      panY: viewport.panY * ratio,
    }
    const backgroundContext = backgroundCanvas.getContext('2d')
    if (!backgroundContext) {
      return
    }
    pendingDrawings.current = removeConfirmedPendingDrawings(
      pendingDrawings.current,
      snapshot.operations,
    )
    const previousBackground = backgroundImageRef.current
    const backgroundImage = getBoardBackgroundImage(
      snapshot.background?.path ?? null,
      snapshot.background?.signedUrl
        ? getBoardBackgroundUrl(snapshot.background.signedUrl)
        : null,
      previousBackground,
    )
    backgroundImageRef.current = backgroundImage
    const image = backgroundImage?.image ?? null
    const render = () => {
      drawBoardBackground(backgroundContext, image, renderViewport)
      drawBoard(ctx, snapshot.state, renderViewport)
    }
    if (image && backgroundImage) {
      image.onload = render
      if (image.complete && image.naturalWidth > 0) {
        render()
      } else if (
        previousBackground?.path !== backgroundImage.path ||
        previousBackground.url !== backgroundImage.url
      ) {
        image.src = backgroundImage.url
      }
    } else {
      render()
    }
    paintPreview.current = () => {
      const previewContext = previewCanvas.getContext('2d')
      if (!previewContext) {
        return
      }
      previewContext.setTransform(1, 0, 0, 1, 0, 0)
      previewContext.clearRect(0, 0, box.width * ratio, box.height * ratio)
      const elements: {
        id: string
        authorId: string
        action: BoardDrawAction
        erasedBy: string[]
        version: number
      }[] = []
      const eraserPreviews: {
        points: { x: number; y: number }[]
        width: number
        color: string
      }[] = []
      for (const [authorId, preview] of Object.entries(channel.previews)) {
        const parsed = boardDrawActionSchema.safeParse(preview.action)
        if (!parsed.success) {
          continue
        }
        if (parsed.data.type === 'erase') {
          if (parsed.data.points && parsed.data.width !== undefined) {
            eraserPreviews.push({
              points: parsed.data.points,
              width: parsed.data.width,
              color:
                snapshot.members.find((member) => member.userId === authorId)
                  ?.color ?? '#ffffff',
            })
          }
        } else {
          elements.push({
            id: crypto.randomUUID(),
            authorId,
            action: parsed.data,
            erasedBy: [],
            version: snapshot.version + 1,
          })
        }
      }
      const pendingElements: {
        id: string
        authorId: string
        action: BoardDrawAction
        erasedBy: string[]
        version: number
      }[] = []
      for (const [operationId, action] of pendingDrawings.current) {
        if (action.type === 'erase') {
          if (action.points && action.width !== undefined) {
            eraserPreviews.push({
              points: action.points,
              width: action.width,
              color: '#f3d37a',
            })
          }
        } else {
          pendingElements.push({
            id: operationId,
            authorId: userId ?? '',
            action,
            erasedBy: [],
            version: snapshot.version + 1,
          })
        }
      }
      if (textDraft && hasDrawingAccess) {
        elements.push({
          id: textDraft.operationId,
          authorId: userId ?? '',
          action: textDraft.action,
          erasedBy: [],
          version: snapshot.version + 1,
        })
      }
      const active = hasDrawingAccess ? drawing.current : null
      if (active) {
        const to = active.points.at(-1) ?? active.from
        let action: BoardDrawAction | null = null
        if (tool === 'stroke' && active.points.length > 1) {
          action = { type: 'stroke', points: active.points, color, width }
        } else if (tool === 'arrow') {
          action = { type: 'arrow', from: active.from, to, color, width }
        } else if (tool === 'line') {
          action = { type: 'line', from: active.from, to, color, width }
        } else if (tool === 'rectangle') {
          action = { type: 'rectangle', from: active.from, to, color, width }
        } else if (tool === 'ellipse') {
          action = { type: 'ellipse', from: active.from, to, color, width }
        } else if (tool === 'circle') {
          const diameter = Math.max(
            Math.abs(to.x - active.from.x),
            Math.abs(to.y - active.from.y),
          )
          action = {
            type: 'ellipse',
            from: active.from,
            to: {
              x:
                active.from.x + Math.sign(to.x - active.from.x || 1) * diameter,
              y:
                active.from.y + Math.sign(to.y - active.from.y || 1) * diameter,
            },
            color,
            width,
          }
        }
        if (action) {
          elements.push({
            id: crypto.randomUUID(),
            authorId: userId ?? snapshot.ownerId,
            action,
            erasedBy: [],
            version: snapshot.version + 1,
          })
        }
      }
      drawBoard(
        previewContext,
        { elements: [...elements, ...pendingElements], history: {} },
        renderViewport,
      )
      if (textDraft && hasDrawingAccess) {
        drawTextSelection(previewContext, textDraft.action, renderViewport)
      }
      for (const preview of eraserPreviews) {
        drawEraserPreview(
          previewContext,
          preview.points,
          preview.width,
          preview.color,
          renderViewport,
        )
      }
      if (active && tool === 'eraser') {
        drawEraserPreview(
          previewContext,
          active.points,
          eraserWidth(width),
          '#f3d37a',
          renderViewport,
        )
      }
      for (const cursor of Object.values(channel.cursors)) {
        const member = snapshot.members.find(
          (item) => item.userId === cursor.userId,
        )
        if (!member) {
          continue
        }
        previewContext.save()
        previewContext.setTransform(
          renderViewport.scale,
          0,
          0,
          renderViewport.scale,
          renderViewport.panX,
          renderViewport.panY,
        )
        previewContext.fillStyle = member.color
        previewContext.beginPath()
        previewContext.arc(
          cursor.point.x,
          cursor.point.y,
          5 / renderViewport.scale,
          0,
          Math.PI * 2,
        )
        previewContext.fill()
        previewContext.font = `${12 / renderViewport.scale}px system-ui`
        previewContext.fillText(
          member.nickname,
          cursor.point.x + 8 / renderViewport.scale,
          cursor.point.y - 8 / renderViewport.scale,
        )
        previewContext.restore()
      }
    }
    paintPreview.current()
    return () => {
      if (image) {
        image.onload = null
      }
    }
  }, [
    canvasWidth,
    channel.previews,
    channel.cursors,
    textDraft,
    hasDrawingAccess,
    state.data,
    zoom,
    pan.x,
    pan.y,
    tool,
    color,
    width,
    userId,
  ])
  const commitTextDraft = useCallback(async () => {
    const draft = textDraftRef.current
    if (!draft) {
      return true
    }
    pendingDrawings.current.set(draft.operationId, draft.action)
    window.requestAnimationFrame(() => paintPreview.current())
    try {
      await boardApi.operation({
        sessionId: id,
        operationId: draft.operationId,
        action: draft.action,
      })
      await refreshState()
      if (textDraftRef.current?.operationId === draft.operationId) {
        setDraft(null)
        channel.sendPreview(null, 1, { force: true })
      }
      return true
    } catch {
      pendingDrawings.current.delete(draft.operationId)
      window.requestAnimationFrame(() => paintPreview.current())
      toast.error('Не удалось сохранить надпись. Она останется черновиком.')
      return false
    }
  }, [channel, id, refreshState])
  const act = useCallback(
    async (action: BoardAction) => {
      if (!hasDrawingAccess) {
        toast.error('Автор сеанса разрешил только просмотр доски.')
        return false
      }
      if (action.type !== 'text' && !(await commitTextDraft())) {
        return false
      }
      const operationId = crypto.randomUUID()
      const optimisticAction = boardDrawActionSchema.safeParse(action)
      if (optimisticAction.success) {
        pendingDrawings.current.set(operationId, optimisticAction.data)
        window.requestAnimationFrame(() => paintPreview.current())
      }
      try {
        await boardApi.operation({
          sessionId: id,
          operationId,
          action,
        })
        await refreshState()
        return true
      } catch {
        pendingDrawings.current.delete(operationId)
        window.requestAnimationFrame(() => paintPreview.current())
        toast.error('Не удалось сохранить действие. Проверьте соединение.')
        return false
      }
    },
    [commitTextDraft, hasDrawingAccess, id, refreshState],
  )
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        void act({ type: event.shiftKey ? 'redo' : 'undo' })
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        void act({ type: 'redo' })
        return
      }
      const shortcut: Record<string, typeof tool> = {
        p: 'stroke',
        a: 'arrow',
        l: 'line',
        r: 'rectangle',
        e: 'ellipse',
        c: 'circle',
        t: 'text',
        x: 'eraser',
        h: 'hand',
      }
      const selected = shortcut[event.key.toLowerCase()]
      if (selected) {
        setTool(selected)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [act, tool])
  const coordinate = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const scale = Math.min(box.width / 1920, box.height / 1080) * zoom
    const viewport: BoardViewport = {
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      scale,
      panX: (box.width - 1920 * scale) / 2 + pan.x * scale,
      panY: (box.height - 1080 * scale) / 2 + pan.y * scale,
    }
    return toBoardPoint({ x: event.clientX, y: event.clientY }, viewport)
  }
  const pointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'hand') {
      channel.setCameraMoving(true)
      handStart.current = {
        x: event.clientX,
        y: event.clientY,
        pan: { x: pan.x, y: pan.y },
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    if (!hasDrawingAccess) {
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = coordinate(event)
    if (tool === 'text' && textDraftRef.current) {
      const box = event.currentTarget.getBoundingClientRect()
      const scale = Math.min(box.width / 1920, box.height / 1080) * zoom
      const mode = hitText(textDraftRef.current.action, point, scale)
      if (mode) {
        textGesture.current = {
          mode,
          start: point,
          original: textDraftRef.current.action,
        }
        return
      }
      void commitTextDraft()
    }
    if (tool === 'text') {
      drawing.current = { from: point, points: [point] }
      channel.setDrawing(true)
      return
    }
    drawing.current = { from: point, points: [point] }
    channel.setDrawing(true)
  }
  const pointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (handStart.current) {
      const box = event.currentTarget.getBoundingClientRect()
      const scale = Math.min(box.width / 1920, box.height / 1080) * zoom
      const camera = {
        zoom,
        x:
          handStart.current.pan.x +
          (event.clientX - handStart.current.x) / scale,
        y:
          handStart.current.pan.y +
          (event.clientY - handStart.current.y) / scale,
      }
      channel.updateCamera(camera)
      scheduleCameraSave(camera)
      return
    }
    if (!hasDrawingAccess) {
      drawing.current = null
      textGesture.current = null
      window.requestAnimationFrame(() => paintPreview.current())
      return
    }
    if (textGesture.current) {
      const gesture = textGesture.current
      const point = coordinate(event)
      const draft = textDraftRef.current
      if (!draft) {
        return
      }
      const next =
        gesture.mode === 'move'
          ? moveText(gesture.original, gesture.start, point)
          : resizeText(gesture.original, gesture.start, point)
      setDraft({ ...draft, action: next })
      channel.sendPreview(
        next,
        Math.max(
          1,
          channel.presence.filter((member) => member.status === 'drawing')
            .length,
        ),
        { sticky: true },
      )
      window.requestAnimationFrame(() => paintPreview.current())
      return
    }
    if (!drawing.current) {
      return
    }
    const point = coordinate(event)
    drawing.current.points.push(point)
    window.requestAnimationFrame(() => paintPreview.current())
    const active = drawing.current
    const from = active.from
    let preview: Record<string, unknown> | null = null
    if (tool === 'stroke') {
      preview = {
        type: 'stroke',
        points: active.points.slice(-8),
        color,
        width,
      }
    } else if (tool === 'eraser') {
      preview = {
        type: 'erase',
        points: active.points.slice(-8),
        width: eraserWidth(width),
      }
    } else if (tool === 'circle') {
      const diameter = Math.max(
        Math.abs(point.x - from.x),
        Math.abs(point.y - from.y),
      )
      preview = {
        type: 'ellipse',
        from,
        to: {
          x: from.x + Math.sign(point.x - from.x || 1) * diameter,
          y: from.y + Math.sign(point.y - from.y || 1) * diameter,
        },
        color,
        width,
      }
    } else if (
      tool === 'arrow' ||
      tool === 'line' ||
      tool === 'rectangle' ||
      tool === 'ellipse'
    ) {
      preview = { type: tool, from, to: point, color, width }
    }
    if (preview) {
      channel.sendPreview(
        preview,
        Math.max(
          1,
          channel.presence.filter((member) => member.status === 'drawing')
            .length,
        ),
      )
    }
    channel.sendCursor(point)
  }
  const pointerUp = () => {
    if (handStart.current) {
      handStart.current = null
      channel.setCameraMoving(false)
      saveCameraNow(channel.camera)
      return
    }
    if (!hasDrawingAccess) {
      textGesture.current = null
      drawing.current = null
      channel.setDrawing(false)
      window.requestAnimationFrame(() => paintPreview.current())
      return
    }
    if (textGesture.current) {
      textGesture.current = null
      if (textDraftRef.current) {
        channel.sendPreview(textDraftRef.current.action, 1, {
          sticky: true,
          force: true,
        })
      }
      return
    }
    const active = drawing.current
    drawing.current = null
    window.requestAnimationFrame(() => paintPreview.current())
    channel.setDrawing(false)
    if (!active) {
      return
    }
    const to = active.points.at(-1) ?? active.from
    const common = { from: active.from, to, color, width }
    if (tool === 'stroke') {
      void act({
        type: 'stroke',
        points: limitPoints(
          simplifyPoints(
            active.points.length > 1 ? active.points : [active.from, to],
            1.5,
          ),
          BOARD_MAX_POINTS,
        ),
        color,
        width,
      })
    } else if (tool === 'arrow') {
      void act({ type: 'arrow', ...common })
    } else if (tool === 'line') {
      void act({ type: 'line', ...common })
    } else if (tool === 'rectangle') {
      void act({ type: 'rectangle', ...common })
    } else if (tool === 'ellipse') {
      void act({ type: 'ellipse', ...common })
    } else if (tool === 'circle') {
      const diameter = Math.max(
        Math.abs(to.x - active.from.x),
        Math.abs(to.y - active.from.y),
      )
      void act({
        type: 'ellipse',
        from: active.from,
        to: {
          x: active.from.x + Math.sign(to.x - active.from.x || 1) * diameter,
          y: active.from.y + Math.sign(to.y - active.from.y || 1) * diameter,
        },
        color,
        width,
      })
    } else if (tool === 'text') {
      setTextPlacement({
        at: active.from,
        color,
        size: boardTextSize(width),
      })
    } else if (tool === 'eraser') {
      void act({
        type: 'erase',
        points: limitPoints(
          simplifyPoints(active.points, 1.5),
          BOARD_MAX_POINTS,
        ),
        width: eraserWidth(width),
      })
    }
  }
  if (!hasRole(access.role, INTERNAL_ROLES)) {
    return (
      <RouteGate roles={INTERNAL_ROLES}>
        <p />
      </RouteGate>
    )
  }
  if (search.invite && join.isError) {
    return (
      <ErrorState
        message="Не удалось присоединиться. Проверьте ссылку и подключение."
        onRetry={() => {
          joined.current = false
          join.reset()
        }}
      />
    )
  }
  if (state.isPending || (search.invite && join.isPending)) {
    return <LoadingState label="Подключаемся к доске…" />
  }
  if (state.isError) {
    return (
      <ErrorState
        message="Не удалось открыть доску. Возможно, она завершена или у вас нет доступа."
        onRetry={() => void state.refetch()}
      />
    )
  }
  const snapshot = state.data
  if (!snapshot) {
    return null
  }
  const owner = snapshot.ownerId === userId
  const tools = [
    { key: 'stroke', label: 'Карандаш', Icon: Pencil },
    { key: 'arrow', label: 'Стрелка', Icon: ArrowUpRight },
    { key: 'line', label: 'Линия', Icon: Minus },
    { key: 'rectangle', label: 'Прямоугольник', Icon: Square },
    { key: 'ellipse', label: 'Эллипс', Icon: Ellipse },
    { key: 'circle', label: 'Окружность', Icon: Circle },
    { key: 'text', label: 'Текст', Icon: Type },
    { key: 'eraser', label: 'Ластик', Icon: Eraser },
    { key: 'hand', label: 'Рука', Icon: Hand },
  ] as const
  return (
    <main
      ref={shellRef}
      className="grid h-full min-h-0 w-full max-w-none grid-rows-[auto_minmax(0,1fr)] gap-2 p-2 sm:gap-3 sm:p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1>{snapshot.title}</h1>
          <p className="text-sm text-muted-foreground">
            {channel.presence.length} участников онлайн ·{' '}
            {channel.status === 'connected' ? 'Подключено' : 'Переподключение…'}
          </p>
          {owner && (
            <div className="mt-2 max-w-md">
              <label className="flex min-h-14 items-start gap-3 rounded-lg border border-border bg-surface-inset px-3.5 py-3 text-sm text-foreground">
                <input
                  id="board-allow-member-drawing-active"
                  type="checkbox"
                  checked={snapshot.allowMemberDrawing}
                  disabled={drawingPermission.isPending}
                  onChange={(event) => {
                    const allowed = event.currentTarget.checked
                    void drawingPermission.mutateAsync(allowed).catch(() => {
                      toast.error('Не удалось изменить доступ к инструментам.')
                    })
                  }}
                  className="mt-0.5 size-4 flex-none accent-primary"
                />
                <span>Разрешить участникам рисовать</span>
              </label>
            </div>
          )}
          {!owner && !snapshot.allowMemberDrawing && (
            <p className="mt-1 text-xs text-muted-foreground">
              Автор разрешил только просмотр доски.
            </p>
          )}
        </div>
        <div className="flex max-w-full flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={async () => {
              if (!(await commitTextDraft())) {
                return
              }
              await boardApi.leave(id)
              await navigate({ to: '/clan/board' })
            }}
          >
            Выйти
          </Button>
          {owner && (
            <Button
              variant="outline"
              onClick={() => {
                if (
                  window.confirm(
                    'Перед завершением скачайте PNG, если он нужен. Завершить сеанс? Все рисунки и фон будут удалены безвозвратно.',
                  )
                ) {
                  void boardApi
                    .finish(id)
                    .then(() => navigate({ to: '/clan/board' }))
                }
              }}
            >
              Завершить
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setShowCursors((value) => !value)}
          >
            {showCursors ? 'Скрыть курсоры' : 'Показать курсоры'}
          </Button>
          {owner && (
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                const url = await boardApi.inviteRefresh(id)
                await navigator.clipboard.writeText(
                  buildInviteUrl(id, url.inviteToken),
                )
                toast.success('Новая ссылка приглашения скопирована')
              }}
            >
              Скопировать приглашение
            </Button>
          )}
          {owner && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                if (
                  window.confirm(
                    'Отозвать ссылку? Уже присоединившиеся участники останутся на доске.',
                  )
                ) {
                  void boardApi
                    .inviteRevoke(id)
                    .then(() => toast.success('Ссылка отозвана'))
                }
              }}
            >
              Отозвать ссылку
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setSharedCamera({ ...channel.camera, zoom: 1 }, true)
            }
          >
            Сброс масштаба
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setSharedCamera({ zoom: 1, x: 0, y: 0 }, true)
            }}
          >
            Подогнать
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setSharedCamera(
                {
                  ...channel.camera,
                  zoom: Math.min(3, zoom * 1.2),
                },
                true,
              )
            }
          >
            +
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setSharedCamera(
                {
                  ...channel.camera,
                  zoom: Math.max(0.25, zoom / 1.2),
                },
                true,
              )
            }
          >
            −
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              if (!(await commitTextDraft())) {
                return
              }
              const refreshed = await refreshState()
              const current = refreshed.data
              if (!current) {
                toast.error('Не удалось загрузить доску для экспорта.')
                return
              }
              const image = new Image()
              if (current.background?.signedUrl) {
                image.crossOrigin = 'anonymous'
                image.src = getBoardBackgroundUrl(current.background.signedUrl)
                await image.decode().catch(() => undefined)
              }
              const blob = await exportBoardPng(
                current,
                image.naturalWidth ? image : null,
              )
              const url = URL.createObjectURL(blob)
              const link = document.createElement('a')
              link.href = url
              link.download = 'murr-board.png'
              link.click()
              URL.revokeObjectURL(url)
            }}
          >
            PNG
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              if (shellRef.current) {
                void toggleBoardFullscreen(shellRef.current)
              }
            }}
          >
            На весь экран
          </Button>
          {owner && (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={background.isPending}
                onClick={() => fileRef.current?.click()}
              >
                Фон карты
              </Button>
              <input
                ref={fileRef}
                hidden
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={async (event) => {
                  const file = event.currentTarget.files?.[0]
                  if (!file) {
                    return
                  }
                  try {
                    await background.mutateAsync(await prepareBoardImage(file))
                    toast.success('Фон добавлен')
                  } catch {
                    toast.error(
                      'Файл не удалось загрузить. Проверьте формат и размер.',
                    )
                  }
                  event.currentTarget.value = ''
                }}
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={!snapshot.background || removeBackground.isPending}
                onClick={() => void removeBackground.mutateAsync()}
              >
                Убрать фон
              </Button>
            </>
          )}
        </div>
      </header>
      <section className={`${tileClass} flex min-h-0 flex-col gap-2 p-2`}>
        <div className="flex flex-wrap items-center gap-2">
          {tools.map(({ key, label, Icon }) => (
            <Button
              key={key}
              size="icon"
              variant={tool === key ? 'default' : 'secondary'}
              disabled={!hasDrawingAccess}
              onClick={() => setTool(key)}
              title={label}
              aria-label={label}
              aria-pressed={tool === key}
            >
              <Icon size={18} aria-hidden="true" />
            </Button>
          ))}
          {owner && (
            <div
              className="flex items-center gap-1 rounded-md border border-primary/40 bg-primary/5 p-1"
              aria-label="Шаблоны карт"
            >
              <span className="hidden items-center gap-1 px-1 text-xs font-medium text-foreground sm:inline-flex">
                <MapIcon size={15} aria-hidden="true" />
                Карты
              </span>
              {boardMapPresets.map((preset) => (
                <Button
                  key={preset.id}
                  size="sm"
                  variant="default"
                  disabled={background.isPending}
                  title={`Установить шаблон карты «${preset.label}»`}
                  aria-label={`Установить шаблон карты «${preset.label}»`}
                  onClick={async () => {
                    try {
                      const file = await loadBoardMapFile(preset)
                      await background.mutateAsync(
                        await prepareBoardImage(file),
                      )
                      toast.success(`Карта ${preset.label} установлена`)
                    } catch {
                      toast.error(
                        'Не удалось установить карту. Попробуйте ещё раз.',
                      )
                    }
                  }}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          )}
          <input
            aria-label="Цвет"
            type="color"
            value={color}
            disabled={!hasDrawingAccess}
            onChange={(event) => setColor(event.target.value)}
          />
          <input
            aria-label="Толщина"
            type="range"
            min="1"
            max="24"
            value={width}
            disabled={!hasDrawingAccess}
            onChange={(event) => setWidth(Number(event.target.value))}
          />
          <Button
            size="icon"
            variant="secondary"
            disabled={!hasDrawingAccess}
            onClick={() => void act({ type: 'undo' })}
            title="Отменить"
            aria-label="Отменить"
          >
            <Undo2 size={18} aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            variant="secondary"
            disabled={!hasDrawingAccess}
            onClick={() => void act({ type: 'redo' })}
            title="Повторить"
            aria-label="Повторить"
          >
            <Redo2 size={18} aria-hidden="true" />
          </Button>
          {owner && (
            <Button
              size="icon"
              variant="secondary"
              onClick={() => {
                if (window.confirm('Очистить все рисунки?')) {
                  void boardApi.clear(id).then(() => state.refetch())
                }
              }}
              title="Очистить доску"
              aria-label="Очистить доску"
            >
              <Trash size={18} aria-hidden="true" />
            </Button>
          )}
        </div>
        {textDraft && (
          <p className="text-xs text-muted-foreground">
            Надпись можно перемещать и менять размер угловым маркером. Она
            закрепится после следующего действия автора.
          </p>
        )}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto lg:flex-row lg:overflow-hidden">
          <div className="relative min-h-[50svh] min-w-0 flex-1 overflow-hidden rounded-md bg-surface-inset lg:min-h-0">
            <canvas
              ref={backgroundCanvasRef}
              className="absolute inset-0 size-full"
              aria-hidden="true"
            />
            <canvas
              ref={canvasRef}
              className="absolute inset-0 size-full"
              aria-hidden="true"
            />
            <canvas
              ref={previewCanvasRef}
              aria-label="Рабочая область доски"
              className="absolute inset-0 size-full touch-none"
              onPointerDown={pointerDown}
              onPointerMove={pointerMove}
              onPointerUp={pointerUp}
              onPointerCancel={pointerUp}
              onWheel={(event) => {
                event.preventDefault()
                setSharedCamera({
                  ...channel.camera,
                  zoom: Math.max(
                    0.25,
                    Math.min(3, zoom * (event.deltaY < 0 ? 1.08 : 0.92)),
                  ),
                })
              }}
              onDragOver={(event) => event.preventDefault()}
              onDrop={async (event) => {
                event.preventDefault()
                if (!owner) {
                  return
                }
                const file = event.dataTransfer.files[0]
                if (!file) {
                  return
                }
                try {
                  await background.mutateAsync(await prepareBoardImage(file))
                  toast.success('Фон добавлен')
                } catch {
                  toast.error(
                    'Файл не удалось загрузить. Проверьте формат и размер.',
                  )
                }
              }}
            />
          </div>
          <div className="h-[32svh] min-h-[230px] w-full flex-none lg:h-auto lg:w-[min(30vw,380px)]">
            <BoardChatPanel
              messages={chat.data?.items ?? []}
              online={channel.presence}
              loading={chat.isPending}
              failed={chat.isError}
              sending={sendChat.isPending}
              onSend={async (message) => {
                await sendChat.mutateAsync(message)
              }}
              onRetry={() => void chat.refetch()}
            />
          </div>
        </div>
        {import.meta.env.DEV && (
          <details className="text-xs text-muted-foreground">
            <summary>Диагностика соединения</summary>
            <p>
              Отправлено: {channel.stats.sentMessages} сообщ.,{' '}
              {channel.stats.sentBytes} Б · получено:{' '}
              {channel.stats.receivedMessages} сообщ.,{' '}
              {channel.stats.receivedBytes} Б · частота:{' '}
              {channel.stats.sentPerSecond}/{channel.stats.receivedPerSecond}{' '}
              сообщ./с
            </p>
          </details>
        )}
      </section>
      <BoardTextDialog
        open={hasDrawingAccess && textPlacement !== null}
        onOpenChange={(open) => {
          if (!open) {
            setTextPlacement(null)
          }
        }}
        onSubmit={async (text) => {
          if (!hasDrawingAccess || !textPlacement) {
            return false
          }
          const action: BoardTextAction = {
            type: 'text',
            ...textPlacement,
            text,
          }
          const draft = { action, operationId: crypto.randomUUID() }
          setDraft(draft)
          channel.sendPreview(action, 1, { sticky: true, force: true })
          return true
        }}
      />
    </main>
  )
}

export const boardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/clan/board',
  component: BoardListRoute,
})
export const boardRoomRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/clan/board/$id',
  validateSearch: z.object({ invite: z.string().min(32).max(128).optional() }),
  component: BoardRoom,
})
