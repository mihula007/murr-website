import type { RealtimeChannel } from '@supabase/supabase-js'
import { AppError } from '@/lib/errors'
import { getSupabaseClient } from './client'

export const BOARD_EVENTS = [
  'operation',
  'preview',
  'cursor',
  'clear',
  'finished',
  'background',
  'drawing-permission',
  'access-revoked',
  'camera',
  'chat-message',
] as const
export type BoardEventName = (typeof BOARD_EVENTS)[number]
export type BoardRealtimeEvent = {
  event: BoardEventName
  payload: Record<string, unknown>
}
export type BoardRealtimeStatus =
  'connecting' | 'connected' | 'disconnected' | 'error'

export type BoardRealtimeHandlers = {
  onEvent: (event: BoardRealtimeEvent) => void
  onPresence: (state: Record<string, unknown[]>) => void
  onStatus: (status: BoardRealtimeStatus) => void
}

function parsePayload(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }
  const parsed: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string') {
      parsed[key] = item
      continue
    }
    try {
      parsed[key] = JSON.parse(item) as unknown
    } catch {
      parsed[key] = item
    }
  }
  return parsed
}

export function openBoardRealtime(
  sessionId: string,
  userId: string,
  handlers: BoardRealtimeHandlers,
) {
  const supabase = getSupabaseClient()
  if (!supabase) {
    throw new AppError('unavailable')
  }
  const channel: RealtimeChannel = supabase.channel(sessionId, {
    config: {
      private: true,
      broadcast: { ack: false, self: false },
      presence: { key: userId },
    },
  })
  for (const event of BOARD_EVENTS) {
    channel.on('broadcast', { event }, ({ payload }) => {
      handlers.onEvent({ event, payload: parsePayload(payload) })
    })
  }
  channel.on('presence', { event: 'sync' }, () => {
    handlers.onPresence(channel.presenceState() as Record<string, unknown[]>)
  })
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      handlers.onStatus('connected')
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      handlers.onStatus('error')
    } else if (status === 'CLOSED') {
      handlers.onStatus('disconnected')
    } else {
      handlers.onStatus('connecting')
    }
  })
  return {
    channel,
    track: (presence: Record<string, string>) => channel.track(presence),
    untrack: () => channel.untrack(),
    send: (event: BoardEventName, payload: Record<string, unknown>) =>
      channel.send({ type: 'broadcast', event, payload }),
    close: () => supabase.removeChannel(channel),
  }
}
