export const pushStatusQueryKey = (userId: string | undefined) =>
  ['push', userId, 'status'] as const
