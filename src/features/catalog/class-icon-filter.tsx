import type { ClassesResponse } from '@contracts/catalog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ClassIcon } from './class-icon'

type ClassItem = ClassesResponse['classes'][number]

type ClassIconFilterProps = {
  classes: readonly ClassItem[]
  selectedClassIds: readonly number[]
  onToggle: (classId: number) => void
}

/** Все классы остаются видимы; пустой выбор трактуется владельцем как «все». */
export function ClassIconFilter({
  classes,
  selectedClassIds,
  onToggle,
}: ClassIconFilterProps) {
  return (
    <fieldset className="grid grid-cols-6 gap-1 min-[900px]:grid-cols-9 min-[1200px]:grid-cols-[repeat(18,minmax(0,1fr))] min-[1200px]:gap-0.5">
      <legend className="sr-only">Фильтр по классам</legend>
      {classes.map((item) => {
        const selected = selectedClassIds.includes(item.id)
        return (
          <Button
            key={item.id}
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Фильтр по классу ${item.name}`}
            aria-pressed={selected}
            title={item.name}
            className={cn(
              'size-11 border border-border bg-surface-inset p-1 lg:size-9 lg:justify-self-center lg:p-0',
              selected &&
                'border-highlight bg-highlight text-background shadow-sm',
            )}
            onClick={() => onToggle(item.id)}
          >
            <ClassIcon
              classId={item.id}
              className={item.name}
              wrapperClassName="size-7 lg:size-8"
            />
          </Button>
        )
      })}
    </fieldset>
  )
}
