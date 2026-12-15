import { z } from 'zod'
import type { Page } from './paging.ts'

export const KH_QUEUE_IDS = [
  'summons',
  'kh_hands',
  'scale_buyout',
  'highest_buyout',
  'highest',
  'meteorites',
  'uf_passes',
  'essence',
  'scale',
  'dobi_stones',
  's_cards',
  'kh_passes',
  'disc',
  'pet',
  'fu_si',
] as const

export type KhQueueId = (typeof KH_QUEUE_IDS)[number]

export const KH_QUEUE_LABELS: Record<KhQueueId, string> = {
  summons: 'призывы',
  kh_hands: 'руки кх:',
  scale_buyout: 'чешуя выкуп:',
  highest_buyout: 'высший выкуп',
  highest: 'высший',
  meteorites: 'метеориты',
  uf_passes: 'проходки уф',
  essence: 'сущность',
  scale: 'чешуя',
  dobi_stones: 'камни доблы',
  s_cards: 'карты s',
  kh_passes: 'проходки кх',
  disc: 'диск',
  pet: 'пет',
  fu_si: 'Фу Си',
}

export const KH_BUYOUT_IDS: readonly KhQueueId[] = [
  'scale_buyout',
  'highest_buyout',
]
export const KH_REGULAR_IDS = KH_QUEUE_IDS.filter(
  (key) => !KH_BUYOUT_IDS.includes(key),
)

export const khQueueKeySchema = z.enum(KH_QUEUE_IDS)

const cursorSchema = z.string().min(1).max(512).optional()
const cursorShape = Object.fromEntries(
  KH_QUEUE_IDS.map((queueId) => [queueId, cursorSchema]),
) as Record<KhQueueId, typeof cursorSchema>

export const khQueuesRequestSchema = z.object({
  cursors: z.object(cursorShape).strict().optional(),
})

export const khQueueEntryIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine((value) => BigInt(value) <= 9_223_372_036_854_775_807n)

export const KH_QUEUE_MARK_TITLE_LIMIT = 80
const khQueueMarkTitleSchema = z
  .string()
  .trim()
  .min(1, 'required')
  .max(KH_QUEUE_MARK_TITLE_LIMIT, 'too_long')
const khQueueMarkScopeSchema = z.enum(['all', 'queue'])

export const khQueueMarkFormSchema = z.object({
  title: khQueueMarkTitleSchema,
  scope: khQueueMarkScopeSchema,
})

export type KhQueueMarkForm = z.infer<typeof khQueueMarkFormSchema>

export const khQueueVisibleMarkSchema = z.object({
  markId: khQueueEntryIdSchema,
  title: khQueueMarkTitleSchema,
  scope: khQueueMarkScopeSchema,
})

export const khQueueEntrySchema = z.object({
  id: khQueueEntryIdSchema,
  userId: z.string().uuid().nullable(),
  gameNickname: z.string().min(1).max(40),
  autoRejoin: z.boolean(),
  isMarked: z.boolean().default(false),
  marks: z.array(khQueueVisibleMarkSchema).optional(),
})

export const khQueuePageSchema = z.object({
  items: z.array(khQueueEntrySchema),
  nextCursor: z.string().min(1).max(512).nullable(),
})

const queuePagesShape = Object.fromEntries(
  KH_QUEUE_IDS.map((queueId) => [queueId, khQueuePageSchema]),
) as Record<KhQueueId, typeof khQueuePageSchema>

export const khQueuesResponseSchema = z.object({
  queues: z.object(queuePagesShape).strict(),
})

export const khQueueActionSchema = z.object({
  queueKey: khQueueKeySchema,
})

export const khQueueEntryActionSchema = khQueueActionSchema.extend({
  entryId: khQueueEntryIdSchema,
})

export const khEligibleMemberRoleSchema = z.enum(['member', 'officer', 'admin'])

export const khEligibleMembersRequestSchema = z.object({
  search: z.string().trim().max(40).optional(),
  cursor: cursorSchema,
})

export const khEligibleMemberSchema = z.object({
  userId: z.string().uuid(),
  gameNickname: z.string().min(1).max(40),
  role: khEligibleMemberRoleSchema,
})

export const khEligibleMembersResponseSchema = z.object({
  items: z.array(khEligibleMemberSchema),
  nextCursor: z.string().min(1).max(512).nullable(),
})

export const khQueueAddSchema = z.object({
  queueKey: khQueueKeySchema,
  userId: z.string().uuid(),
})

const khMarkTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('profile'), userId: z.string().uuid() }),
  z.object({ kind: z.literal('entry'), entryId: khQueueEntryIdSchema }),
])

export const khSetMarkSchema = z
  .object({
    target: khMarkTargetSchema,
    marked: z.boolean(),
    markId: khQueueEntryIdSchema.optional(),
    title: khQueueMarkTitleSchema.optional(),
    scope: khQueueMarkScopeSchema.optional(),
    queueKey: khQueueKeySchema.optional(),
  })
  .superRefine((input, context) => {
    if (!input.marked) {
      return
    }
    if (
      input.scope === 'queue' &&
      input.target.kind === 'profile' &&
      !input.queueKey
    ) {
      context.addIssue({
        code: 'custom',
        path: ['queueKey'],
        message: 'required',
      })
    }
    if (
      (input.target.kind === 'entry' || input.scope === 'all') &&
      input.queueKey
    ) {
      context.addIssue({
        code: 'custom',
        path: ['queueKey'],
        message: 'invalid',
      })
    }
  })

export const khQueueProfileMarkSchema = z.object({
  kind: z.literal('profile'),
  markId: khQueueEntryIdSchema,
  userId: z.string().uuid(),
  gameNickname: z.string().min(1).max(40),
  title: khQueueMarkTitleSchema,
  scope: khQueueMarkScopeSchema,
  queueKey: khQueueKeySchema.nullable(),
  activeQueueKeys: z.array(khQueueKeySchema).max(15),
})

export const khQueueEntryMarkSchema = z.object({
  kind: z.literal('entry'),
  markId: khQueueEntryIdSchema,
  entryId: khQueueEntryIdSchema,
  queueKey: khQueueKeySchema,
  gameNickname: z.string().min(1).max(40),
  title: khQueueMarkTitleSchema,
})

export const khQueueMarksResponseSchema = z.object({
  items: z.array(
    z.discriminatedUnion('kind', [
      khQueueProfileMarkSchema,
      khQueueEntryMarkSchema,
    ]),
  ),
})

export const khQueueLimitSchema = z.object({
  maxActiveQueues: z.number().int().min(1).max(15),
  limitedQueueKeys: z
    .array(khQueueKeySchema)
    .min(1)
    .max(15)
    .refine(
      (queueKeys) => new Set(queueKeys).size === queueKeys.length,
      'duplicate',
    )
    .optional(),
})

export const khQueueSettingsResponseSchema = z.object({
  maxActiveQueues: z.number().int().min(1).max(15),
  limitedQueueKeys: z.array(khQueueKeySchema).min(1).max(15),
  activeQueueCount: z.number().int().min(0).max(15),
})

export const khQueueRepeatSchema = khQueueEntryActionSchema.extend({
  autoRejoin: z.boolean(),
})

export const KH_REWARD_HISTORY_PAGE_SIZE = 20

const nullableDate = z.iso
  .date()
  .nullish()
  .transform((value) => value ?? null)

export const khRewardHistoryRequestSchema = z
  .object({
    dateFrom: nullableDate,
    dateTo: nullableDate,
    cursor: z
      .string()
      .max(512, 'invalid')
      .nullish()
      .transform((value) => value || null),
  })
  .superRefine((value, ctx) => {
    if (value.dateFrom && value.dateTo && value.dateFrom > value.dateTo) {
      ctx.addIssue({
        code: 'custom',
        path: ['dateTo'],
        message: 'invalid',
      })
    }
  })

export const khRewardHistoryRowSchema = z.object({
  id: khQueueEntryIdSchema,
  queueKey: khQueueKeySchema,
  rewardName: z.string().min(1).max(80),
  userId: z.string().uuid().nullable(),
  gameNickname: z.string().min(1).max(40),
  issuedAt: z.iso.datetime({ offset: true }),
})

export const khRewardHistoryResponseSchema = z.object({
  items: z.array(khRewardHistoryRowSchema),
  nextCursor: z.string().min(1).max(512).nullable(),
})

const historyColumnCursorShape = Object.fromEntries(
  KH_QUEUE_IDS.map((queueId) => [queueId, cursorSchema]),
) as Record<KhQueueId, typeof cursorSchema>

export const khHistoryColumnsRequestSchema = z
  .object({
    dateFrom: nullableDate,
    dateTo: nullableDate,
    cursors: z.object(historyColumnCursorShape).strict().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.dateFrom && value.dateTo && value.dateFrom > value.dateTo) {
      ctx.addIssue({
        code: 'custom',
        path: ['dateTo'],
        message: 'invalid',
      })
    }
  })

const historyColumnPagesShape = Object.fromEntries(
  KH_QUEUE_IDS.map((queueId) => [queueId, khRewardHistoryResponseSchema]),
) as Record<KhQueueId, typeof khRewardHistoryResponseSchema>

export const khHistoryColumnsResponseSchema = z.object({
  queues: z.object(historyColumnPagesShape).strict(),
})

export type KhQueuesRequest = z.input<typeof khQueuesRequestSchema>
export type KhQueueEntry = z.infer<typeof khQueueEntrySchema>
export type KhEligibleMembersRequest = z.input<
  typeof khEligibleMembersRequestSchema
>
export type KhEligibleMember = z.infer<typeof khEligibleMemberSchema>
export type KhEligibleMembersResponse = z.infer<
  typeof khEligibleMembersResponseSchema
>
export type KhQueueAdd = z.infer<typeof khQueueAddSchema>
export type KhSetMark = z.infer<typeof khSetMarkSchema>
export type KhQueueMark = z.infer<
  (typeof khQueueMarksResponseSchema)['shape']['items']['element']
>
export type KhQueueMarksResponse = z.infer<typeof khQueueMarksResponseSchema>
export type KhQueuePage = z.infer<typeof khQueuePageSchema>
export type KhQueuesResponse = z.infer<typeof khQueuesResponseSchema>
export type KhQueueAction = z.infer<typeof khQueueActionSchema>
export type KhQueueEntryAction = z.infer<typeof khQueueEntryActionSchema>
export type KhQueueLimit = z.infer<typeof khQueueLimitSchema>
export type KhQueueSettingsResponse = z.infer<
  typeof khQueueSettingsResponseSchema
>
export type KhQueueRepeat = z.infer<typeof khQueueRepeatSchema>
export type KhRewardHistoryRequest = z.input<
  typeof khRewardHistoryRequestSchema
>
export type KhRewardHistoryResponse = z.infer<
  typeof khRewardHistoryResponseSchema
>
export type KhRewardHistoryRow = z.infer<typeof khRewardHistoryRowSchema>
export type KhRewardHistoryPage = Page<KhRewardHistoryRow>
export type KhHistoryColumnsRequest = z.input<
  typeof khHistoryColumnsRequestSchema
>
export type KhHistoryColumnsResponse = z.infer<
  typeof khHistoryColumnsResponseSchema
>
