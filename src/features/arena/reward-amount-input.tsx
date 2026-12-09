import { useLayoutEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'

const separators = /[\s\u00a0\u202f]/g

function formatInput(value: string) {
  const normalized = value
    .replace(separators, '')
    .replace(',', '.')
    .replace(/[^\d.]/g, '')
  if (!normalized) {
    return ''
  }
  const decimalIndex = normalized.indexOf('.')
  const integerPart =
    decimalIndex < 0 ? normalized : normalized.slice(0, decimalIndex)
  const fraction =
    decimalIndex < 0
      ? null
      : normalized.slice(decimalIndex + 1).replace(/\./g, '')
  const integer = new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: 0,
  }).format(Number(integerPart || '0'))
  return fraction === null ? integer : `${integer},${fraction.slice(0, 2)}`
}

export function RewardAmountInput({
  id,
  label,
  value,
  onValueChange,
  onRawValueChange,
}: {
  id: string
  label: string
  value: number
  onValueChange: (value: number) => void
  onRawValueChange?: (value: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingCaret = useRef<number | null>(null)
  const [displayValue, setDisplayValue] = useState(() =>
    value
      ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(
          value,
        )
      : '',
  )
  useLayoutEffect(() => {
    if (pendingCaret.current === null) {
      return
    }
    inputRef.current?.setSelectionRange(
      pendingCaret.current,
      pendingCaret.current,
    )
    pendingCaret.current = null
  }, [displayValue])
  return (
    <Input
      ref={inputRef}
      id={id}
      aria-label={label}
      type="text"
      inputMode="decimal"
      value={displayValue}
      onChange={(event) => {
        const input = event.currentTarget.value
        const caret = event.currentTarget.selectionStart ?? input.length
        const countBefore = input.slice(0, caret).replace(separators, '').length
        const next = formatInput(input)
        let nextCaret = 0
        let count = 0
        for (let index = 0; index < next.length; index += 1) {
          if (!/[\s\u00a0\u202f]/.test(next[index]!)) {
            count += 1
          }
          if (count >= countBefore) {
            nextCaret = index + 1
            break
          }
        }
        pendingCaret.current = nextCaret
        setDisplayValue(next)
        const normalized = next.replace(separators, '').replace(',', '.')
        const parsed = Number(normalized)
        onValueChange(normalized && Number.isFinite(parsed) ? parsed : 0)
        onRawValueChange?.(normalized)
      }}
    />
  )
}
