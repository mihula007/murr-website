import { useMutation } from '@tanstack/react-query'
import { signOut } from './auth-api'
import { removeCurrentBrowserPush } from '@/features/push/api'

/**
 * Выход из аккаунта. Кеш запросов очищает `SessionProvider` при смене
 * пользователя; `onBeforeSignOut` — локальная очистка вызывающей стороны.
 */
export function useSignOut(onBeforeSignOut?: () => void | Promise<void>) {
  return useMutation({
    mutationFn: async () => {
      await removeCurrentBrowserPush()
      await onBeforeSignOut?.()
      await signOut()
    },
  })
}
