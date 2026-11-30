import { Button } from '@/components/ui/button'
import { FormError } from '@/components/form/form-error'
import { usePush, togglePushPreference } from './use-push'

const categories = [
  ['news', 'Новости и объявления'],
  ['events', 'События и сборы'],
  ['votes', 'Голосования'],
  ['personal', 'Мои события'],
] as const

export function PushPreferencesPanel() {
  const { status, preferenceMutation, enableMutation, removeMutation } =
    usePush()
  if (status.isLoading) {
    return (
      <p className="text-sm text-muted-foreground">
        Загружаем настройки уведомлений…
      </p>
    )
  }
  if (status.isError || !status.data) {
    return <FormError message="Настройки push-уведомлений сейчас недоступны." />
  }
  const { preferences, devices } = status.data
  const supported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  const permission = supported ? Notification.permission : 'unsupported'
  const enabled = devices.length > 0
  return (
    <section className="grid gap-3" aria-labelledby="push-title">
      <div>
        <h2
          id="push-title"
          className="m-0 font-sans text-base font-bold text-primary"
        >
          Push-уведомления
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Уведомления Murr на этом устройстве. Все категории выключены, пока вы
          их не включите.
        </p>
      </div>
      {!supported ? (
        <output className="text-sm text-muted-foreground">
          Этот браузер не поддерживает push-уведомления. Остальные возможности
          сайта доступны.
        </output>
      ) : null}
      {permission === 'denied' ? (
        <output className="text-sm text-muted-foreground">
          Разрешение запрещено в настройках браузера. Измените его там, чтобы
          получать уведомления.
        </output>
      ) : null}
      {supported && permission !== 'denied' ? (
        <Button
          type="button"
          variant="secondary"
          disabled={enableMutation.isPending}
          onClick={() => enableMutation.mutate()}
        >
          {enableMutation.isPending
            ? 'Подключаем…'
            : enabled
              ? 'Подключить это устройство'
              : 'Включить push на этом устройстве'}
        </Button>
      ) : null}
      {enableMutation.isError ? (
        <FormError message="Не удалось подключить push-уведомления. Попробуйте ещё раз." />
      ) : null}
      {categories.map(([category, label]) => (
        <div
          key={category}
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2"
        >
          <span>{label}</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={preferenceMutation.isPending || !enabled}
            aria-pressed={preferences[category]}
            onClick={() =>
              preferenceMutation.mutate(
                togglePushPreference(preferences, category),
              )
            }
          >
            {preferences[category] ? 'Включено' : 'Выключено'}
          </Button>
        </div>
      ))}
      {preferenceMutation.isError ? (
        <FormError message="Не удалось сохранить настройки уведомлений." />
      ) : null}
      {devices.length > 0 ? (
        <div className="grid gap-2 border-t border-border pt-3">
          <strong className="text-sm">Подключённые устройства</strong>
          {devices.map((device) => (
            <div
              key={device.id}
              className="flex flex-wrap items-center justify-between gap-2 text-sm"
            >
              <span>
                Браузер · подключено{' '}
                {new Date(device.createdAt).toLocaleDateString('ru-RU')}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={removeMutation.isPending}
                onClick={() => removeMutation.mutate(device)}
              >
                Отключить
              </Button>
            </div>
          ))}
        </div>
      ) : null}
      {removeMutation.isError ? (
        <FormError message="Не удалось отключить устройство." />
      ) : null}
    </section>
  )
}
