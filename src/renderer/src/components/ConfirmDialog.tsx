import { useLayoutEffect, useRef } from 'react'
import type { ConfirmDialogTone } from '../hooks/useConfirmDialog'
import { ModalDialog } from './ModalDialog'

interface ConfirmDialogProps {
  title: string
  message: string
  confirmLabel: string
  confirmTone?: ConfirmDialogTone
  secondaryLabel?: string
  onConfirm: () => void
  onSecondary?: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  confirmTone = 'primary',
  secondaryLabel,
  onConfirm,
  onSecondary,
  onCancel
}: ConfirmDialogProps) {
  const isDanger = confirmTone === 'danger'
  const confirmButtonClassName = isDanger ? 'btn btn-danger' : 'btn btn-primary'
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null)
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null)

  // Focus after ModalDialog's useLayoutEffect calls showModal(); React autoFocus runs too early on a closed <dialog>.
  useLayoutEffect(() => {
    if (isDanger) {
      cancelButtonRef.current?.focus()
    } else {
      confirmButtonRef.current?.focus()
    }
  }, [isDanger])

  return (
    <ModalDialog
      role="alertdialog"
      ariaLabelledBy="confirm-dialog-title"
      ariaDescribedBy="confirm-dialog-message"
      autoFocusDialog={false}
      closedBy="closerequest"
      onClose={onCancel}
    >
      <h3 id="confirm-dialog-title" className="modal-title">
        {title}
      </h3>
      <p id="confirm-dialog-message" className="modal-message">
        {message}
      </p>
      <div className="modal-actions">
        <button ref={cancelButtonRef} type="button" className="btn" onClick={onCancel}>
          취소
        </button>
        {secondaryLabel && onSecondary && (
          <button type="button" className="btn" onClick={onSecondary}>
            {secondaryLabel}
          </button>
        )}
        <button
          ref={confirmButtonRef}
          type="button"
          className={confirmButtonClassName}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </ModalDialog>
  )
}
