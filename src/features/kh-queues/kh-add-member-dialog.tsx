import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import type { KhQueueId } from '@contracts/kh'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { LoadingState } from '@/components/states/loading-state'
import { ErrorState } from '@/components/states/error-state'
import { ScrollableVirtualList, pagingOf } from '@/components/virtual-list'
import { KH_QUEUE_LABELS } from '@contracts/kh'
import { useAddKhQueueMember, useKhEligibleMembers } from './api'

type KhAddMemberDialogProps = {
  queueKey: KhQueueId
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function KhAddMemberDialog({
  queueKey,
  open,
  onOpenChange,
}: KhAddMemberDialogProps) {
  const [search, setSearch] = useState('')
  const members = useKhEligibleMembers(search)
  const add = useAddKhQueueMember()
  const items = members.data?.pages.flatMap((page) => page.items) ?? []

  async function addMember(userId: string) {
    try {
      await add.mutateAsync({ queueKey, userId })
      onOpenChange(false)
    } catch {
      // The mutation error is shown below and the dialog stays open for retry.
    }
  }

  const addError = add.isError
    ? add.error.code === 'state_conflict'
      ? 'Участник уже в очереди или достигнут лимит. Обновите список.'
      : 'Не удалось добавить участника. Попробуйте ещё раз.'
    : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(calc(100vw-28px),560px)] max-h-[90dvh] gap-5 p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>
            Добавить участника в очередь «{KH_QUEUE_LABELS[queueKey]}»
          </DialogTitle>
          <DialogDescription>
            Выберите участника с ролью «член», «офицер» или «администратор». Он
            сразу появится в конце очереди.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-1.5">
          <label htmlFor="kh-add-member-search" className="text-sm font-medium">
            Поиск участника
          </label>
          <Input
            id="kh-add-member-search"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Введите игровой ник"
          />
        </div>

        {addError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
          >
            {addError}
          </p>
        ) : null}

        {members.isPending ? (
          <LoadingState label="Загружаем участников…" />
        ) : members.isError ? (
          <ErrorState
            title="Не удалось найти участников"
            onRetry={() => void members.refetch()}
          />
        ) : items.length === 0 ? (
          <p className="rounded-lg border border-border bg-surface-inset/40 p-4 text-center text-sm text-muted-foreground">
            Участники не найдены
          </p>
        ) : (
          <ScrollableVirtualList
            items={items}
            getKey={(member) => member.userId}
            renderItem={(member) => (
              <Button
                type="button"
                variant="outline"
                className="min-h-12 w-full justify-start gap-3 text-left"
                aria-label={`Добавить ${member.gameNickname}`}
                disabled={add.isPending}
                onClick={() => void addMember(member.userId)}
              >
                <UserPlus aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">
                  {member.gameNickname}
                </span>
                <span className="text-xs text-muted-foreground">
                  {member.role === 'member'
                    ? 'член'
                    : member.role === 'officer'
                      ? 'офицер'
                      : 'администратор'}
                </span>
              </Button>
            )}
            label="Участники для добавления"
            estimateSize={54}
            viewportRows={7}
            viewportHeight="min(48dvh, 384px)"
            paging={pagingOf(members)}
          />
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Отмена
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
