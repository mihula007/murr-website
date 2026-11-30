import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usePwa } from './pwa-context'

export function PwaUpdateControl() {
  const {
    updateAvailable,
    updateBlocked,
    hasUnsavedChanges,
    activateUpdate,
  } = usePwa()
  if (!updateAvailable && !updateBlocked) return null

  return (
    <div className="flex flex-wrap items-center gap-2" role="status">
      <Button
        variant="secondary"
        size="sm"
        className="h-[42px] flex-none gap-1.5 px-2.5 text-xs max-[560px]:size-[38px] max-[560px]:px-0"
        aria-label="Обновить Murr"
        title="Обновить Murr"
        disabled={hasUnsavedChanges || !updateAvailable}
        onClick={activateUpdate}
      >
        <RefreshCw aria-hidden="true" size={16} />
        <span className="max-[560px]:sr-only">Обновить Murr</span>
      </Button>
      {hasUnsavedChanges || updateBlocked ? (
        <span className="sr-only">
          Сначала сохраните изменения во всех открытых окнах Murr.
        </span>
      ) : null}
    </div>
  )
}
