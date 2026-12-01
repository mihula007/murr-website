import type { ComponentProps, Ref } from 'react'
import * as SheetPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  dialogCloseClass,
  dialogDescriptionClass,
  overlayClass,
} from './dialog'

export const Sheet = SheetPrimitive.Root
export const SheetTrigger = SheetPrimitive.Trigger
export const SheetClose = SheetPrimitive.Close

/** Боковая панель слева на базе Dialog: фокус-ловушка, Escape, блокировка прокрутки фона. */
export function SheetContent({
  className,
  children,
  closeLabel = 'Закрыть',
  gestureEnabled = false,
  isDragging = false,
  isGestureSettling = false,
  contentRef,
  overlayRef,
  ...props
}: ComponentProps<typeof SheetPrimitive.Content> & {
  closeLabel?: string
  gestureEnabled?: boolean
  isDragging?: boolean
  isGestureSettling?: boolean
  contentRef?: Ref<HTMLDivElement>
  overlayRef?: Ref<HTMLDivElement>
}) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay
        ref={overlayRef}
        className={cn(
          overlayClass,
          'transition-opacity duration-[var(--gesture-duration,220ms)] ease-out opacity-[var(--gesture-opacity,1)] motion-reduce:transition-none',
          'data-[dragging]:animate-none data-[dragging]:transition-none',
          'data-[gesture-settling]:animate-none data-[gesture-settling]:data-[state=open]:animate-none',
          isDragging &&
            'animate-none transition-none data-[state=open]:animate-none',
        )}
        data-dragging={isDragging ? '' : undefined}
        data-gesture-settling={isGestureSettling ? '' : undefined}
      />
      <SheetPrimitive.Content
        ref={contentRef}
        className={cn(
          'fixed inset-y-0 left-0 z-60 flex w-[min(88vw,360px)] flex-col gap-4 overflow-y-auto border-r border-border-strong bg-surface-header px-4 py-5 text-foreground shadow-sheet transition-[transform] duration-[var(--gesture-duration,220ms)] ease-out [transform:translateX(var(--gesture-x,0px))] data-[state=open]:animate-in data-[state=open]:slide-in-from-left motion-reduce:animate-none motion-reduce:transition-none',
          gestureEnabled && 'touch-pan-y',
          'data-[dragging]:animate-none data-[dragging]:transition-none',
          'data-[gesture-settling]:animate-none data-[gesture-settling]:data-[state=open]:animate-none',
          isDragging &&
            'animate-none transition-none data-[state=open]:animate-none',
          className,
        )}
        data-dragging={isDragging ? '' : undefined}
        data-gesture-settling={isGestureSettling ? '' : undefined}
        {...props}
      >
        {children}
        <SheetPrimitive.Close
          className={dialogCloseClass}
          aria-label={closeLabel}
        >
          <X aria-hidden="true" size={18} />
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  )
}

export function SheetTitle({
  className,
  ...props
}: ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      className={cn(
        'm-0 pr-11 font-sans text-[13px] font-black tracking-[0.13em]',
        className,
      )}
      {...props}
    />
  )
}

export function SheetDescription({
  className,
  ...props
}: ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      className={cn(dialogDescriptionClass, className)}
      {...props}
    />
  )
}
