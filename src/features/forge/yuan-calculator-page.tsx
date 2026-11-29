import { useEffect, useMemo, useRef } from 'react'
import { useForm } from '@tanstack/react-form'
import { z } from 'zod'
import yuanMoonPalace from '@/assets/yuan-moon-palace.png'
import { FormField, fieldAria, fieldError } from '@/components/form/form-field'
import { PageHeader } from '@/components/states/page-header'
import { Card, Panel } from '@/components/ui/surfaces'
import { Input } from '@/components/ui/input'
import { readStored, writeStored } from '@/lib/storage'
import {
  calculateYuanPrice,
  parseYuanRate,
} from '../../../shared/forge/calculations/index'

const yuanValuesSchema = z.object({
  goldRate: z.string(),
  bonus: z.union([z.literal(30), z.literal(40)]),
})

const yuanFormSchema = yuanValuesSchema.extend({
  goldRate: z.string().refine((value) => parseYuanRate(value) !== null, {
    message: 'invalid',
  }),
})

type YuanValues = z.infer<typeof yuanValuesSchema>

function readValues(storageKey: string): YuanValues {
  try {
    const value: unknown = JSON.parse(
      readStored(storageKey, ['local']) ?? 'null',
    )
    const parsed = yuanValuesSchema.safeParse(value)
    return parsed.success
      ? { ...parsed.data, goldRate: formatYuanRate(parsed.data.goldRate) }
      : { goldRate: '', bonus: 30 }
  } catch {
    return { goldRate: '', bonus: 30 }
  }
}

function formatYuanRate(value: string) {
  const normalized = value.replace(/[ \u00a0\u202f]/g, '').replace('.', ',')
  if (!/^\d*(?:,\d*)?$/.test(normalized)) {
    return value
  }

  const [integerPart = '', fractionPart] = normalized.split(',')
  const groupedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')
  return fractionPart === undefined
    ? groupedInteger
    : `${groupedInteger},${fractionPart}`
}

function formatPrice(value: number) {
  return new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

export function YuanCalculatorPage({ userId }: { userId: string }) {
  const storageKey = `murr:forge:${userId}:yuan`
  const defaults = useMemo(() => readValues(storageKey), [storageKey])
  const activeStorageKey = useRef(storageKey)
  const form = useForm({
    defaultValues: defaults,
    validators: { onChange: yuanFormSchema },
    onSubmit: async () => undefined,
  })

  useEffect(() => {
    form.reset(defaults)
    activeStorageKey.current = storageKey
  }, [defaults, form, storageKey])

  return (
    <div className="relative isolate grid h-[calc(100svh-76px)] min-w-0 content-center overflow-hidden max-[560px]:h-[calc(100svh-66px)]">
      <img
        src={yuanMoonPalace}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 z-0 size-full object-cover object-center"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 bg-linear-to-r from-background/25 via-background/5 to-transparent"
      />
      <section className="relative z-10 grid min-w-0 -translate-y-4 content-center gap-5 p-3 sm:p-5 lg:w-1/2">
        <PageHeader
          title="Юани"
          description="Сколько рублей за 1кк юаней (без учета бонуса карточек за категорию от 1 до 6)."
        />
        <Card className="grid min-w-0 gap-5 border-border-accent bg-surface-header/90 shadow-xl backdrop-blur-sm">
          <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
            <div className="grid min-w-0 content-start gap-5">
              <form.Field name="goldRate">
                {(field) => {
                  const error = fieldError(field.state.meta, false)
                  const hint =
                    'Пробелы отделяют тысячи, запятая — дробную часть. Введите курс больше нуля; можно использовать точку.'
                  return (
                    <FormField
                      id="yuan-gold-rate"
                      label="Курс голды"
                      hint={hint}
                      error={error}
                    >
                      <Input
                        {...fieldAria('yuan-gold-rate', error, hint)}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={field.state.value}
                        onChange={(event) => {
                          const input = event.currentTarget
                          const cursor =
                            input.selectionStart ?? input.value.length
                          const visibleBeforeCursor = input.value
                            .slice(0, cursor)
                            .replace(/[ \u00a0\u202f]/g, '')
                            .replace('.', ',').length
                          const formatted = formatYuanRate(input.value)
                          let formattedCursor = 0
                          let visibleCharacters = 0
                          while (
                            formattedCursor < formatted.length &&
                            visibleCharacters < visibleBeforeCursor
                          ) {
                            if (formatted[formattedCursor] !== '\u00a0') {
                              visibleCharacters += 1
                            }
                            formattedCursor += 1
                          }
                          field.handleChange(formatted)
                          requestAnimationFrame(() => {
                            input.setSelectionRange(
                              formattedCursor,
                              formattedCursor,
                            )
                          })
                        }}
                        onBlur={field.handleBlur}
                      />
                    </FormField>
                  )
                }}
              </form.Field>
              <form.Field name="bonus">
                {(field) => (
                  <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0">
                    <legend className="font-sans text-sm font-semibold text-foreground">
                      Бонус при покупке
                    </legend>
                    <div className="grid grid-cols-2 gap-3">
                      {([30, 40] as const).map((bonus) => (
                        <label
                          key={bonus}
                          className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-border bg-surface-inset px-4 py-3 text-sm font-semibold text-foreground has-checked:border-primary has-checked:bg-secondary"
                        >
                          <input
                            className="size-4 accent-primary"
                            type="radio"
                            name={field.name}
                            value={bonus}
                            checked={field.state.value === bonus}
                            onChange={() => field.handleChange(bonus)}
                          />
                          +{bonus}%
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
              </form.Field>
            </div>
            <form.Subscribe selector={(state) => state.values}>
              {(values) => {
                const goldRate = parseYuanRate(values.goldRate)
                const result =
                  goldRate === null
                    ? null
                    : calculateYuanPrice(goldRate, values.bonus)
                return (
                  <>
                    <PersistValues
                      storageKey={storageKey}
                      activeStorageKey={activeStorageKey.current}
                      values={values}
                    />
                    <Panel
                      aria-live="polite"
                      aria-atomic="true"
                      className="grid min-w-0 content-center gap-3 border-border-accent/60 bg-surface-header/85 lg:min-h-52"
                    >
                      <p className="m-0 text-sm text-muted-foreground">
                        Стоимость 1 млн игровых юаней
                      </p>
                      <p className="m-0 break-words font-sans text-3xl font-bold text-primary sm:text-4xl">
                        {result === null ? '—' : `${formatPrice(result)} руб.`}
                      </p>
                      <p className="m-0 text-xs text-muted-foreground">
                        Комиссия аукциона 2% учтена в расчёте.
                      </p>
                    </Panel>
                  </>
                )
              }}
            </form.Subscribe>
          </div>
        </Card>
      </section>
    </div>
  )
}

function PersistValues({
  storageKey,
  activeStorageKey,
  values,
}: {
  storageKey: string
  activeStorageKey: string
  values: YuanValues
}) {
  useEffect(() => {
    if (activeStorageKey === storageKey) {
      writeStored(storageKey, JSON.stringify(values), ['local'])
    }
  }, [activeStorageKey, storageKey, values])
  return null
}
