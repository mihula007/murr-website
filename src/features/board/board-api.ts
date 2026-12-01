import type {
  BoardCreatedSession,
  BoardAction,
  BoardSessionState,
  BoardSessionsResponse,
} from '@contracts/board'
import { callApi } from '@/lib/supabase/api'

export const boardApi = {
  sessions: () => callApi<BoardSessionsResponse>('board/sessions'),
  create: (title: string) =>
    callApi<{ session: BoardCreatedSession; inviteToken: string }>(
      'board/create',
      { title },
    ),
  join: (sessionId: string, inviteToken: string) =>
    callApi<{ sessionId: string }>('board/join', { sessionId, inviteToken }),
  leave: (sessionId: string) =>
    callApi<{ sessionId: string }>('board/leave', { sessionId }),
  state: (sessionId: string) =>
    callApi<BoardSessionState>('board/state', { sessionId }),
  operation: (input: {
    sessionId: string
    operationId: string
    action: BoardAction
  }) =>
    callApi<{ operationId: string; version: number }>('board/operation', input),
  inviteRefresh: (sessionId: string) =>
    callApi<{ inviteToken: string }>('board/invite-refresh', { sessionId }),
  inviteRevoke: (sessionId: string) =>
    callApi<{ sessionId: string }>('board/invite-revoke', { sessionId }),
  clear: (sessionId: string) =>
    callApi<{ sessionId: string; version: number; operationId: string }>(
      'board/clear',
      { sessionId },
    ),
  finish: (sessionId: string) =>
    callApi<{ sessionId: string }>('board/finish', { sessionId }),
  heartbeat: (sessionIds: string[]) =>
    callApi<{ ok: boolean }>('board/heartbeat', { sessionIds }),
  backgroundStart: (input: {
    sessionId: string
    mimeType: string
    sizeBytes: number
    width: number
    height: number
  }) =>
    callApi<{ backgroundId: string; path: string; token: string }>(
      'board/background-start',
      input,
    ),
  backgroundComplete: (sessionId: string, backgroundId: string) =>
    callApi<{ background: BoardSessionState['background'] }>(
      'board/background-complete',
      { sessionId, backgroundId },
    ),
  backgroundRemove: (sessionId: string) =>
    callApi<{ sessionId: string }>('board/background-remove', { sessionId }),
}
