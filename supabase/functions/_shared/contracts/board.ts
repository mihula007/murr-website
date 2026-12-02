import { z } from 'zod'

export const BOARD_MAX_MEMBERS = 30
export const BOARD_MAX_SESSIONS_PER_USER = 50
export const BOARD_MAX_TITLE = 80
export const BOARD_MAX_POINTS = 256
export const BOARD_MAX_ERASE_TARGETS = 100
export const BOARD_MAX_HISTORY = 100
export const BOARD_MAX_ELEMENTS = 10_000
export const BOARD_MAX_STATE_BYTES = 1_048_576
export const BOARD_MAX_ACTION_BYTES = 8_192
export const BOARD_MAX_OPERATIONS = 50_000
export const BOARD_OPERATION_LOG_SIZE = 200
export const BOARD_MAX_BACKGROUND_BYTES = 1_048_576
export const BOARD_MAX_BACKGROUND_DIMENSION = 8_192
export type BoardPoint = { x: number; y: number }

const uuidSchema = z.uuid()
const coordinateSchema = z.number().finite().min(-100_000).max(100_000)
const pointSchema = z.object({ x: coordinateSchema, y: coordinateSchema })
const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/i)
const widthSchema = z.number().finite().min(1).max(64)

const strokeSchema = z.object({
  type: z.literal('stroke'),
  points: z.array(pointSchema).min(2).max(BOARD_MAX_POINTS),
  color: colorSchema,
  width: widthSchema,
})
const arrowSchema = z.object({
  type: z.literal('arrow'),
  from: pointSchema,
  to: pointSchema,
  color: colorSchema,
  width: widthSchema,
})
const lineSchema = z.object({
  type: z.literal('line'),
  from: pointSchema,
  to: pointSchema,
  color: colorSchema,
  width: widthSchema,
})
const rectangleSchema = z.object({
  type: z.literal('rectangle'),
  from: pointSchema,
  to: pointSchema,
  color: colorSchema,
  width: widthSchema,
})
const ellipseSchema = z.object({
  type: z.literal('ellipse'),
  from: pointSchema,
  to: pointSchema,
  color: colorSchema,
  width: widthSchema,
})
const textSchema = z.object({
  type: z.literal('text'),
  at: pointSchema,
  text: z.string().trim().min(1).max(240),
  color: colorSchema,
  size: z.number().int().min(10).max(96),
})
const eraseSchema = z
  .object({
    type: z.literal('erase'),
    // targetIds accepts the earlier whole-element eraser format for active rooms.
    targetIds: z
      .array(uuidSchema)
      .min(1)
      .max(BOARD_MAX_ERASE_TARGETS)
      .optional(),
    points: z.array(pointSchema).min(1).max(BOARD_MAX_POINTS).optional(),
    width: widthSchema.optional(),
  })
  .refine(
    (action) =>
      (action.targetIds !== undefined &&
        action.points === undefined &&
        action.width === undefined) ||
      (action.targetIds === undefined &&
        action.points !== undefined &&
        action.width !== undefined),
  )
const undoSchema = z.object({ type: z.literal('undo') })
const redoSchema = z.object({ type: z.literal('redo') })

export const boardDrawActionSchema = z.discriminatedUnion('type', [
  strokeSchema,
  arrowSchema,
  lineSchema,
  rectangleSchema,
  ellipseSchema,
  textSchema,
  eraseSchema,
])
export const boardActionSchema = z.discriminatedUnion('type', [
  strokeSchema,
  arrowSchema,
  lineSchema,
  rectangleSchema,
  ellipseSchema,
  textSchema,
  eraseSchema,
  undoSchema,
  redoSchema,
])
export type BoardAction = z.infer<typeof boardActionSchema>
export type BoardDrawAction = Exclude<BoardAction, { type: 'undo' | 'redo' }>

const boardElementSchema = z.object({
  id: uuidSchema,
  authorId: uuidSchema,
  action: boardDrawActionSchema,
  erasedBy: z.array(uuidSchema).max(BOARD_MAX_HISTORY),
  version: z.number().int().positive(),
})
export type BoardElement = z.infer<typeof boardElementSchema>

const boardHistorySchema = z.record(
  z.string().uuid(),
  z.object({
    authorId: uuidSchema,
    action: boardActionSchema,
    targetIds: z.array(uuidSchema).max(BOARD_MAX_ERASE_TARGETS).optional(),
    undoId: uuidSchema.optional(),
    version: z.number().int().positive(),
  }),
)
export const boardStateSchema = z.object({
  elements: z.array(boardElementSchema).max(BOARD_MAX_ELEMENTS),
  history: boardHistorySchema,
})
export type BoardState = z.infer<typeof boardStateSchema>

export const boardSessionIdSchema = z.object({ sessionId: uuidSchema })
export const boardCreateSchema = z.object({
  title: z.string().trim().min(1).max(BOARD_MAX_TITLE),
  allowMemberDrawing: z.boolean().default(false),
})
export const boardDrawingPermissionSchema = z.object({
  ...boardSessionIdSchema.shape,
  allowMemberDrawing: z.boolean(),
})
export const boardJoinSchema = z.object({
  sessionId: uuidSchema,
  inviteToken: z.string().min(32).max(128),
})
export const boardOperationSchema = z.object({
  sessionId: uuidSchema,
  operationId: uuidSchema,
  action: boardActionSchema,
})
export const boardStateRequestSchema = boardSessionIdSchema
export const boardCameraSchema = z.object({
  sessionId: uuidSchema,
  zoom: z.number().finite().min(0.25).max(3),
  x: coordinateSchema,
  y: coordinateSchema,
})
export const boardChatListSchema = boardSessionIdSchema
export const boardChatSendSchema = z.object({
  sessionId: uuidSchema,
  message: z.string().trim().min(1).max(500),
})
export const boardHeartbeatSchema = z.object({
  sessionIds: z.array(uuidSchema).min(1).max(BOARD_MAX_SESSIONS_PER_USER),
})
export const boardBackgroundStartSchema = z.object({
  ...boardSessionIdSchema.shape,
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  sizeBytes: z.number().int().min(1).max(BOARD_MAX_BACKGROUND_BYTES),
  width: z.number().int().min(1).max(BOARD_MAX_BACKGROUND_DIMENSION),
  height: z.number().int().min(1).max(BOARD_MAX_BACKGROUND_DIMENSION),
})
export const boardBackgroundCompleteSchema = z.object({
  ...boardSessionIdSchema.shape,
  backgroundId: uuidSchema,
})
export const boardBackgroundRemoveSchema = boardSessionIdSchema

export type BoardSessionSummary = {
  id: string
  title: string
  ownerNickname: string
  expiresAt: string
  createdAt: string
  isOwner: boolean
}
export type BoardCreatedSession = {
  id: string
  title: string
  createdAt: string
  expiresAt: string
  isOwner: true
}
export type BoardSessionsResponse = { items: BoardSessionSummary[] }
export type BoardOperationRecord = {
  operationId: string
  version: number
  authorId: string
  action: BoardAction
}
export type BoardSessionState = {
  sessionId: string
  title: string
  ownerId: string
  expiresAt: string
  allowMemberDrawing: boolean
  camera: BoardCamera
  version: number
  state: BoardState
  members: BoardPresenceMember[]
  background: {
    path: string
    mimeType: string
    sizeBytes: number
    width: number
    height: number
    signedUrl: string
  } | null
  operations: BoardOperationRecord[]
}
export type BoardCamera = { zoom: number; x: number; y: number }
export type BoardChatMessage = {
  id: string
  authorId: string
  authorNickname: string
  message: string
  createdAt: string
}
export type BoardBackground = NonNullable<BoardSessionState['background']>
export type BoardPresenceMember = {
  userId: string
  nickname: string
  color: string
}
