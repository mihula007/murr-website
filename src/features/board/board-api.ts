import type {
  BoardCreatedSession,
  BoardCamera,
  BoardChatMessage,
  BoardAction,
  BoardSessionState,
  BoardSessionsResponse,
} from '@contracts/board'
import { callApi } from '@/lib/supabase/api'

export const boardApi = {
  sessions: () => callApi<BoardSessionsResponse>('board/sessions'),
  create: (input: { title: string; allowMemberDrawing: boolean }) =>
    callApi<{ session: BoardCreatedSession; inviteToken: string }>(
      'board/create',
      input,
    ),
  join: (sessionId: string, inviteToken: string) =>
    callApi<{ sessionId: string }>('board/join', { sessionId, inviteToken }),
  leave: (sessionId: string) =>
    callApi<{ sessionId: string }>('board/leave', { sessionId }),
  state: (sessionId: string) =>
    callApi<BoardSessionState>('board/state', { sessionId }),
  camera: (sessionId: string, camera: BoardCamera) =>
    callApi<{ sessionId: string; camera: BoardCamera }>('board/camera', {
      sessionId,
      ...camera,
    }),
  chatList: (sessionId: string) =>
    callApi<{ items: BoardChatMessage[] }>('board/chat-list', { sessionId }),
  chatSend: (sessionId: string, message: string) =>
    callApi<{ message: BoardChatMessage }>('board/chat-send', {
      sessionId,
      message,
    }),
  operation: (input: {
    sessionId: string
    operationId: string
    action: BoardAction
  }) =>
    callApi<{ operationId: string; version: number }>('board/operation', input),
  drawingPermission: (sessionId: string, allowMemberDrawing: boolean) =>
    callApi<{ sessionId: string; allowMemberDrawing: boolean }>(
      'board/drawing-permission',
      { sessionId, allowMemberDrawing },
    ),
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
    callApi<{ backgroundId: string; path: string }>(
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
