import { z } from 'zod'
import {
  channelsSchema,
  type ChannelRecipients,
  type SendableChannel,
} from './broadcasts.ts'
import { pvpTournamentIdSchema } from './pvp.ts'

export const pvpBroadcastPreviewSchema = pvpTournamentIdSchema
export const pvpBroadcastSendSchema = pvpTournamentIdSchema.extend({
  channels: channelsSchema,
})
export type PvpBroadcastPreviewResponse = {
  channels: Record<SendableChannel, ChannelRecipients>
}
export type PvpBroadcastSendRequest = z.input<typeof pvpBroadcastSendSchema>

export type ArenaCallbackAction = {
  kind: 'arena'
  messageId: string
  revision: number
  decision: 'r' | 'x' | 'c'
}
export function arenaCallbackData(
  messageId: string,
  revision: number,
  decision: ArenaCallbackAction['decision'],
) {
  return `ar:${messageId}:${revision}:${decision}`
}
export function parseArenaCallback(data: string): ArenaCallbackAction | null {
  const parsed =
    /^ar:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\d{1,9}):([rxc])$/.exec(
      data,
    )
  return parsed
    ? {
        kind: 'arena',
        messageId: parsed[1]!,
        revision: Number(parsed[2]),
        decision: parsed[3] as ArenaCallbackAction['decision'],
      }
    : null
}
