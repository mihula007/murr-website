import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Select } from '@/components/ui/select'
import { formatDateTimeMsk } from '@/lib/format-date'
import { moscowToUtc } from '@contracts/moscow-time'

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

function moscowToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  )
  return `${values.year}-${values.month}-${values.day}`
}

function dateLabel(value: string) {
  const [date, time] = value.split('T')
  if (!date || !time || !Number.isFinite(new Date(value).getTime())) {
    return 'Выбрать дату и время'
  }
  return formatDateTimeMsk(moscowToUtc(date, time).toISOString())
}

function pad(value: number) {
  return String(value).padStart(2, '0')
}

export function ArenaDateTimePicker({
  id,
  title,
  value,
  onChange,
  onBlur,
  ariaInvalid,
  ariaDescribedBy,
  defaultTime,
}: {
  id: string
  title: string
  value: string
  onChange: (value: string) => void
  onBlur: () => void
  ariaInvalid?: boolean
  ariaDescribedBy?: string | undefined
  defaultTime: string
}) {
  const today = moscowToday()
  const [open, setOpen] = useState(false)
  const [draftDate, setDraftDate] = useState(today)
  const [hour, setHour] = useState(defaultTime.slice(0, 2))
  const [minute, setMinute] = useState(defaultTime.slice(3, 5))
  const [month, setMonth] = useState(() => {
    const [year, monthNumber] = today.split('-').map(Number)
    return { year: year!, month: monthNumber! - 1 }
  })

  const openPicker = (nextOpen: boolean) => {
    if (nextOpen) {
      const currentDate = value.split('T')[0] || today
      const [year, monthNumber] = currentDate.split('-').map(Number)
      const currentTime = value.split('T')[1]
      setDraftDate(currentDate)
      setHour(currentTime?.slice(0, 2) || defaultTime.slice(0, 2))
      setMinute(currentTime?.slice(3, 5) || defaultTime.slice(3, 5))
      setMonth({ year: year!, month: monthNumber! - 1 })
    } else {
      onBlur()
    }
    setOpen(nextOpen)
  }

  const firstDay = new Date(Date.UTC(month.year, month.month, 1)).getUTCDay()
  const leadingDays = (firstDay + 6) % 7
  const daysInMonth = new Date(
    Date.UTC(month.year, month.month + 1, 0),
  ).getUTCDate()
  const monthLabel = new Intl.DateTimeFormat('ru-RU', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(month.year, month.month, 1)))
  const monthCells = Array.from(
    { length: leadingDays + daysInMonth },
    (_, index) => index - leadingDays + 1,
  )

  const shiftMonth = (amount: number) => {
    const date = new Date(Date.UTC(month.year, month.month + amount, 1))
    setMonth({ year: date.getUTCFullYear(), month: date.getUTCMonth() })
  }

  return (
    <Dialog open={open} onOpenChange={openPicker}>
      <DialogTrigger asChild>
        <button
          id={id}
          type="button"
          data-invalid={ariaInvalid || undefined}
          aria-describedby={ariaDescribedBy}
          aria-haspopup="dialog"
          className="flex min-h-11 w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-lg border border-input bg-input-background px-3 py-2.5 text-left text-sm text-foreground hover:border-input-hover aria-[invalid=true]:border-destructive data-[invalid=true]:border-destructive"
        >
          <span className={value ? '' : 'text-placeholder'}>
            {value ? dateLabel(value) : 'Выбрать дату и время'}
          </span>
          <CalendarDays
            aria-hidden="true"
            size={18}
            className="shrink-0 text-primary"
          />
        </button>
      </DialogTrigger>
      <DialogContent className="w-[min(calc(100vw-28px),390px)] gap-5 p-5 sm:p-5">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">
            Выберите дату и время по московскому времени.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            aria-label="Предыдущий месяц"
            onClick={() => shiftMonth(-1)}
            className="grid size-10 cursor-pointer place-items-center rounded-lg border border-border-strong bg-secondary text-foreground hover:border-primary"
          >
            <ChevronLeft aria-hidden="true" size={18} />
          </button>
          <h3 className="m-0 text-center text-base font-bold capitalize">
            {monthLabel}
          </h3>
          <button
            type="button"
            aria-label="Следующий месяц"
            onClick={() => shiftMonth(1)}
            className="grid size-10 cursor-pointer place-items-center rounded-lg border border-border-strong bg-secondary text-foreground hover:border-primary"
          >
            <ChevronRight aria-hidden="true" size={18} />
          </button>
        </div>
        <div aria-label={monthLabel} className="grid grid-cols-7 gap-1">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              aria-hidden="true"
              className="grid h-7 place-items-center text-xs text-muted-foreground"
            >
              {day}
            </div>
          ))}
          {monthCells.map((day, index) => {
            if (day < 1 || day > daysInMonth) {
              return <span key={`empty-${index}`} aria-hidden="true" />
            }
            const date = `${month.year}-${pad(month.month + 1)}-${pad(day)}`
            const selected = date === draftDate
            const isToday = date === today
            return (
              <button
                key={date}
                type="button"
                aria-label={new Intl.DateTimeFormat('ru-RU', {
                  dateStyle: 'long',
                  timeZone: 'UTC',
                }).format(new Date(`${date}T00:00:00Z`))}
                aria-pressed={selected}
                onClick={() => setDraftDate(date)}
                className={`grid aspect-square w-full cursor-pointer place-items-center rounded-lg text-sm transition-colors hover:bg-secondary ${selected ? 'bg-primary font-bold text-primary-foreground hover:bg-primary' : 'text-foreground'} ${isToday && !selected ? 'ring-1 ring-border-accent' : ''}`}
              >
                {day}
              </button>
            )
          })}
        </div>
        <section className="grid gap-2">
          <h3 className="m-0 text-sm font-bold">Время (МСК)</h3>
          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1.5 text-sm font-semibold">
              <span>Часы</span>
              <Select
                aria-label="Часы"
                value={hour}
                onValueChange={setHour}
                options={Array.from({ length: 24 }, (_, index) => ({
                  value: pad(index),
                  label: pad(index),
                }))}
              />
            </div>
            <div className="grid gap-1.5 text-sm font-semibold">
              <span>Минуты</span>
              <Select
                aria-label="Минуты"
                value={minute}
                onValueChange={setMinute}
                options={Array.from({ length: 60 }, (_, index) => ({
                  value: pad(index),
                  label: pad(index),
                }))}
              />
            </div>
          </div>
        </section>
        <div className="flex flex-wrap justify-end gap-3">
          <button
            type="button"
            onClick={() => {
              onChange('')
              openPicker(false)
            }}
            className="cursor-pointer rounded-lg border-0 bg-transparent px-3 py-2 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            Очистить
          </button>
          <button
            type="button"
            onClick={() => {
              onChange(`${draftDate}T${hour}:${minute}`)
              openPicker(false)
            }}
            className="cursor-pointer rounded-lg border border-button-primary-border bg-linear-135/srgb from-button-primary-from to-button-primary-to px-4 py-2 text-sm font-bold text-primary-foreground"
          >
            Выбрать
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
