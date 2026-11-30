import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { usePwa } from './pwa-context'

export function PwaInstallControl() {
  const { installed, installHelp, closeInstallHelp, requestInstall } = usePwa()
  if (installed) {
    return null
  }

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        className="h-[42px] flex-none gap-1.5 px-2.5 text-xs max-[560px]:size-[38px] max-[560px]:px-0"
        aria-label="Установить Murr"
        title="Установить Murr"
        onClick={() => void requestInstall()}
      >
        <Download aria-hidden="true" size={16} />
        <span className="max-[560px]:sr-only">Установить Murr</span>
      </Button>
      <Dialog
        open={installHelp !== null}
        onOpenChange={(open) => {
          if (!open) {
            closeInstallHelp()
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Установить Murr</DialogTitle>
            <DialogDescription>
              {installHelp === 'ios'
                ? 'Откройте pwmurr.ru в Safari, нажмите кнопку «Поделиться», затем выберите «На экран Домой». Если сайт открыт в другом браузере, сначала откройте его в Safari.'
                : 'В меню браузера выберите установку приложения или добавление на главный экран. Название пункта зависит от браузера.'}
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </>
  )
}
