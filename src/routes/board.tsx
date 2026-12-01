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
  useJoinBoardSession,
  useBoardState,
} from '@/features/board/board-queries'
import { useBoardChannel } from '@/features/board/use-board-channel'
import { boardApi } from '@/features/board/board-api'
import { drawBoard, drawBoardBackground } from '@/features/board/render'
import {
  simplifyPoints,
  limitPoints,
  toBoardPoint,
  type BoardViewport,
} from '@/features/board/geometry'
import { elementBounds } from '@/features/board/geometry'
import {
  exportBoardPng,
  toggleBoardFullscreen,
} from '@/features/board/export-png'
import { prepareBoardImage } from '@/features/board/images'
import { buildInviteUrl } from '@/features/board/invite-link'
import { formatDateTimeMsk } from '@/lib/format-date'
import {
  useBoardBackground,
  useRemoveBoardBackground,
} from '@/features/board/board-queries'
import {
  boardDrawActionSchema,
  BOARD_MAX_POINTS,
  type BoardAction,
  type BoardDrawAction,
} from '@contracts/board'
import { rootRoute } from './root'

const boardTitle = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Обязательное поле')
    .max(80, 'Не более 80 символов'),
})

function BoardList() {
  const access = useAccess()
  const navigate = useNavigate()
  const query = useBoardSessions()
  const create = useCreateBoardSession()
  const form = useForm({
    defaultValues: { title: '' },
    validators: { onChange: boardTitle },
    onSubmitInvalid: focusFirstInvalid,
    onSubmit: async ({ value }) => {
      try {
        const result = await create.mutateAsync(value.title)
        await navigate({
          to: '/clan/board/$id',
          params: { id: result.session.id },
          search: { invite: result.inviteToken },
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
      {hasRole(access.role, MANAGER_ROLES) && (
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
          <Button
            type="submit"
            disabled={create.isPending}
            className="self-end"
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
    <RouteGate roles={INTERNAL_ROLES}>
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
  const joined = useRef(false)
  const state = useBoardState(
    id,
    Boolean(userId) && !join.isPending && !search.invite,
  )
  const refreshState = state.refetch
  const channel = useBoardChannel({
    sessionId: id,
    userId: userId ?? '',
    nickname:
      state.data?.members.find((member) => member.userId === userId)
        ?.nickname ?? 'Участник',
    enabled: Boolean(state.data && userId),
    showRemoteCursors: showCursors,
  })
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const backgroundCanvasRef = useRef<HTMLCanvasElement>(null)
  const previewCanvasRef = useRef<HTMLCanvasElement>(null)
  const shellRef = useRef<HTMLElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const background = useBoardBackground(id)
  const removeBackground = useRemoveBoardBackground(id)
  const [zoom, setZoom] = useState(1)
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
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const handStart = useRef<{
    x: number
    y: number
    pan: { x: number; y: number }
  } | null>(null)
  const drawing = useRef<{
    from: { x: number; y: number }
    points: { x: number; y: number }[]
  } | null>(null)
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
    canvas.width = Math.max(1, Math.round(box.width * ratio))
    canvas.height = Math.max(1, Math.round(box.height * ratio))
    backgroundCanvas.width = canvas.width
    backgroundCanvas.height = canvas.height
    previewCanvas.width = canvas.width
    previewCanvas.height = canvas.height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return
    }
    const scale = Math.min(box.width / 1920, box.height / 1080) * zoom
    const viewport = {
      width: box.width,
      height: box.height,
      scale,
      panX: (box.width - 1920 * scale) / 2 + pan.x,
      panY: (box.height - 1080 * scale) / 2 + pan.y,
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
    const image = new Image()
    const render = () => {
      backgroundContext.fillStyle = '#ebe9e3'
      backgroundContext.fillRect(0, 0, box.width * ratio, box.height * ratio)
      drawBoardBackground(backgroundContext, image, renderViewport)
      drawBoard(ctx, snapshot.state, renderViewport)
    }
    image.onload = render
    if (snapshot.background?.signedUrl) {
      image.src = snapshot.background.signedUrl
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
      for (const [authorId, preview] of Object.entries(channel.previews)) {
        const parsed = boardDrawActionSchema.safeParse(preview.action)
        if (parsed.success && parsed.data.type !== 'erase') {
          elements.push({
            id: crypto.randomUUID(),
            authorId,
            action: parsed.data,
            erasedBy: [],
            version: snapshot.version + 1,
          })
        }
      }
      const active = drawing.current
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
      drawBoard(previewContext, { elements, history: {} }, renderViewport)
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
      image.onload = null
    }
  }, [
    canvasWidth,
    channel.previews,
    channel.cursors,
    state.data,
    zoom,
    pan,
    tool,
    color,
    width,
    userId,
  ])
  const act = useCallback(
    async (action: BoardAction) => {
      try {
        await boardApi.operation({
          sessionId: id,
          operationId: crypto.randomUUID(),
          action,
        })
        await refreshState()
      } catch {
        toast.error('Не удалось сохранить действие. Проверьте соединение.')
      }
    },
    [id, refreshState],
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
      panX: (box.width - 1920 * scale) / 2 + pan.x,
      panY: (box.height - 1080 * scale) / 2 + pan.y,
    }
    return toBoardPoint({ x: event.clientX, y: event.clientY }, viewport)
  }
  const pointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'hand') {
      handStart.current = { x: event.clientX, y: event.clientY, pan }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = coordinate(event)
    drawing.current = { from: point, points: [point] }
    channel.setDrawing(true)
  }
  const pointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (handStart.current) {
      setPan({
        x: handStart.current.pan.x + event.clientX - handStart.current.x,
        y: handStart.current.pan.y + event.clientY - handStart.current.y,
      })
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
      const text = window.prompt('Текст на доске')?.trim()
      if (text) {
        void act({
          type: 'text',
          at: active.from,
          text,
          color,
          size: Math.max(10, width * 6),
        })
      }
    } else if (tool === 'eraser') {
      const hit = snapshot?.state.elements
        .filter((element) => {
          const bounds = elementBounds(element)
          return (
            active.from.x >= bounds.x - 16 &&
            active.from.x <= bounds.x + bounds.width + 16 &&
            active.from.y >= bounds.y - 16 &&
            active.from.y <= bounds.y + bounds.height + 16
          )
        })
        .map((element) => element.id)
        .slice(0, 100)
      if (hit?.length) {
        void act({ type: 'erase', targetIds: hit })
      }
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
    ['stroke', 'Карандаш'],
    ['arrow', 'Стрелка'],
    ['line', 'Линия'],
    ['rectangle', 'Прямоугольник'],
    ['ellipse', 'Эллипс'],
    ['circle', 'Окружность'],
    ['text', 'Текст'],
    ['eraser', 'Ластик'],
    ['hand', 'Рука'],
  ] as const
  return (
    <main
      ref={shellRef}
      className="mx-auto grid h-[calc(100dvh-5rem)] w-full max-w-[1600px] grid-rows-[auto_1fr] gap-3 p-3 sm:p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1>{snapshot.title}</h1>
          <p className="text-sm text-muted-foreground">
            {snapshot.members.length} участников ·{' '}
            {channel.status === 'connected' ? 'Подключено' : 'Переподключение…'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() =>
              void boardApi
                .leave(id)
                .then(() => navigate({ to: '/clan/board' }))
            }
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
              Обновить ссылку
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
          <Button size="sm" variant="secondary" onClick={() => setZoom(1)}>
            Сброс масштаба
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setZoom(1)
              setPan({ x: 0, y: 0 })
            }}
          >
            Подогнать
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setZoom((value) => Math.min(3, value * 1.2))}
          >
            +
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setZoom((value) => Math.max(0.25, value / 1.2))}
          >
            −
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              const image = new Image()
              if (snapshot.background?.signedUrl) {
                image.crossOrigin = 'anonymous'
                image.src = snapshot.background.signedUrl
                await image.decode().catch(() => undefined)
              }
              const blob = await exportBoardPng(
                snapshot,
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
          {tools.map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={tool === key ? 'default' : 'secondary'}
              onClick={() => setTool(key)}
              title={label}
            >
              {label}
            </Button>
          ))}
          <input
            aria-label="Цвет"
            type="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
          />
          <input
            aria-label="Толщина"
            type="range"
            min="1"
            max="24"
            value={width}
            onChange={(event) => setWidth(Number(event.target.value))}
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void act({ type: 'undo' })}
          >
            Отменить
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void act({ type: 'redo' })}
          >
            Повторить
          </Button>
          {owner && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                if (window.confirm('Очистить все рисунки?')) {
                  void boardApi.clear(id).then(() => state.refetch())
                }
              }}
            >
              Очистить
            </Button>
          )}
        </div>
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-md bg-surface-inset">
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
              setZoom((value) =>
                Math.max(
                  0.25,
                  Math.min(3, value * (event.deltaY < 0 ? 1.08 : 0.92)),
                ),
              )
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
        <div
          className="flex flex-wrap gap-2 text-xs text-muted-foreground"
          aria-label="Участники онлайн"
        >
          {channel.presence.map((member) => (
            <Badge key={member.userId}>
              {member.nickname} ·{' '}
              {member.status === 'drawing' ? 'рисует' : 'в сети'}
            </Badge>
          ))}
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
