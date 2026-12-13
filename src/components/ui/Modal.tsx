import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ModalProps {
  open: boolean
  onClose: () => void
  children: ReactNode
  title?: string
  description?: string
  className?: string
  label?: string
  hideClose?: boolean
}

export function Modal({ open, onClose, children, title, description, className, label, hideClose }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    dialog.showModal()
    document.body.classList.add('dialog-open')
    return () => {
      dialog.close()
      if (!document.querySelector('dialog[open]')) document.body.classList.remove('dialog-open')
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <dialog ref={ref}
      aria-labelledby={title ? titleId : undefined} aria-label={title ? undefined : label}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
      className="cadence-dialog fixed inset-0 m-0 h-full max-h-none w-full max-w-none items-end justify-center bg-transparent p-0 text-foreground sm:items-center sm:p-4">
      <div className={cn('flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-card shadow-elevated sm:max-w-lg sm:rounded-2xl', className)}>
        {(title || !hideClose) && <div className="flex items-start justify-between gap-4 border-b border-border p-5">
          <div>
            {title && <h2 id={titleId} className="text-lg font-semibold tracking-tight">{title}</h2>}
            {description && <p id={descriptionId} className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
          </div>
          {!hideClose && <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary focus-ring" aria-label="Close">
            <X size={20} />
          </button>}
        </div>}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </dialog>, document.body,
  )
}
