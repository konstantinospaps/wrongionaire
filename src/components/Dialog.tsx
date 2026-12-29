import { useEffect, useRef, type ReactNode } from 'react'
import { t } from '../copy'
import { IconButton } from './Button'

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(34rem,calc(100vw-2rem))] animate-rise panel p-0 text-ivory backdrop:bg-night/80"
    >
      <div className="p-5 sm:p-6">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="pt-1.5 font-display text-2xl font-bold">{title}</h2>
          <IconButton icon="close" label={t.controls.close} onClick={onClose} />
        </div>
        {children}
      </div>
    </dialog>
  )
}
