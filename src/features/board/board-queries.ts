import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { BoardChatMessage, BoardSessionState } from '@contracts/board'
import { boardApi } from './board-api'
import { uploadBoardBackground } from '@/lib/supabase/board-storage'
import type { PreparedBoardImage } from './images'

export const boardKeys = {
  all: ['clan-board'] as const,
  sessions: () => [...boardKeys.all, 'sessions'] as const,
  state: (sessionId: string) => [...boardKeys.all, 'state', sessionId] as const,
  chat: (sessionId: string) => [...boardKeys.all, 'chat', sessionId] as const,
}

export function useBoardSessions(enabled = true) {
  return useQuery({
    queryKey: boardKeys.sessions(),
    queryFn: boardApi.sessions,
    enabled,
  })
}

export function useBoardState(sessionId: string, enabled = true) {
  return useQuery({
    queryKey: boardKeys.state(sessionId),
    queryFn: () => boardApi.state(sessionId),
    enabled: enabled && Boolean(sessionId),
  })
}

export function useBoardChat(sessionId: string, enabled = true) {
  return useQuery({
    queryKey: boardKeys.chat(sessionId),
    queryFn: () => boardApi.chatList(sessionId),
    enabled: enabled && Boolean(sessionId),
  })
}

export function useSendBoardChatMessage(sessionId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (message: string) => boardApi.chatSend(sessionId, message),
    onSuccess: ({ message }) => {
      queryClient.setQueryData<{ items: BoardChatMessage[] }>(
        boardKeys.chat(sessionId),
        (current) => ({
          items: [
            ...(current?.items ?? []).filter((item) => item.id !== message.id),
            message,
          ].slice(-100),
        }),
      )
    },
  })
}

export function useSaveBoardCamera(sessionId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (camera: { zoom: number; x: number; y: number }) =>
      boardApi.camera(sessionId, camera),
    onSuccess: ({ camera }) => {
      queryClient.setQueryData<BoardSessionState>(
        boardKeys.state(sessionId),
        (state) => (state ? { ...state, camera } : state),
      )
    },
  })
}

export function useCreateBoardSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: boardApi.create,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: boardKeys.sessions() })
    },
  })
}

export function useBoardDrawingPermission(sessionId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (allowed: boolean) =>
      boardApi.drawingPermission(sessionId, allowed),
    onSuccess: async (result) => {
      queryClient.setQueryData<BoardSessionState>(
        boardKeys.state(sessionId),
        (state) =>
          state
            ? { ...state, allowMemberDrawing: result.allowMemberDrawing }
            : state,
      )
    },
  })
}

export function useJoinBoardSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      sessionId,
      inviteToken,
    }: {
      sessionId: string
      inviteToken: string
    }) => boardApi.join(sessionId, inviteToken),
    onSuccess: async (_result, { sessionId }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: boardKeys.sessions() }),
        queryClient.invalidateQueries({ queryKey: boardKeys.state(sessionId) }),
      ])
    },
  })
}

export function useLeaveBoardSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: boardApi.leave,
    onSuccess: async (_result, sessionId) => {
      queryClient.removeQueries({ queryKey: boardKeys.state(sessionId) })
      await queryClient.invalidateQueries({ queryKey: boardKeys.sessions() })
    },
  })
}

export function useBoardOperation() {
  return useMutation({ mutationFn: boardApi.operation })
}

export function useBoardInviteRefresh() {
  return useMutation({ mutationFn: boardApi.inviteRefresh })
}

export function useBoardInviteRevoke() {
  return useMutation({ mutationFn: boardApi.inviteRevoke })
}

export function useClearBoard() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: boardApi.clear,
    onSuccess: (result) =>
      queryClient.setQueryData<BoardSessionState>(
        boardKeys.state(result.sessionId),
        (state) =>
          state
            ? {
                ...state,
                version: result.version,
                state: { elements: [], history: {} },
              }
            : state,
      ),
  })
}

export function useFinishBoard() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: boardApi.finish,
    onSuccess: async (_result, sessionId) => {
      queryClient.removeQueries({ queryKey: boardKeys.state(sessionId) })
      await queryClient.invalidateQueries({ queryKey: boardKeys.sessions() })
    },
  })
}

export function useBoardBackground(sessionId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (image: PreparedBoardImage) => {
      const upload = await boardApi.backgroundStart({
        sessionId,
        mimeType: image.mimeType,
        sizeBytes: image.sizeBytes,
        width: image.width,
        height: image.height,
      })
      await uploadBoardBackground({
        ...upload,
        blob: image.blob,
        mimeType: image.mimeType,
      })
      return await boardApi.backgroundComplete(sessionId, upload.backgroundId)
    },
    onSuccess: async (result) => {
      queryClient.setQueryData<BoardSessionState>(
        boardKeys.state(sessionId),
        (state) =>
          state ? { ...state, background: result.background } : state,
      )
      await queryClient.invalidateQueries({
        queryKey: boardKeys.state(sessionId),
      })
    },
  })
}

export function useRemoveBoardBackground(sessionId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => boardApi.backgroundRemove(sessionId),
    onSuccess: async () => {
      queryClient.setQueryData<BoardSessionState>(
        boardKeys.state(sessionId),
        (state) => (state ? { ...state, background: null } : state),
      )
      await queryClient.invalidateQueries({
        queryKey: boardKeys.state(sessionId),
      })
    },
  })
}
