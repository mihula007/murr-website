import { useEffect, useMemo, useRef } from 'react'
import { useForm } from '@tanstack/react-form'
import { z } from 'zod'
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
    return parsed.success ? parsed.data : { goldRate: '', bonus: 30 }
  } catch {
    return { goldRate: '', bonus: 30 }
  }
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
    <div className="grid min-w-0 gap-5">
      <PageHeader
        title="Юани"
        description="Сколько рублей за 1кк юаней (без учета бонуса за карточки)"
      />
      <Card className="grid min-w-0 gap-5">
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
          <div className="grid min-w-0 content-start gap-5">
            <form.Field name="goldRate">
              {(field) => {
                const error = fieldError(field.state.meta, false)
                const hint =
                  'Введите курс больше нуля; можно использовать запятую или точку.'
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
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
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
                    className="grid min-w-0 content-center gap-3 lg:min-h-52"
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
