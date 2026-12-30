import { type ReactNode, type SyntheticEvent, useLayoutEffect, useRef } from 'react'

export type ModalDialogClosedBy = 'any' | 'closerequest' | 'none'

export interface ModalDialogProps {
  dialogClassName?: string
  role?: 'alertdialog'
  ariaLabel?: string
  ariaLabelledBy?: string
  ariaDescribedBy?: string
  autoFocusDialog?: boolean
  closedBy?: ModalDialogClosedBy
  isDismissDisabled?: boolean
  testId?: string
  onClose: () => void
  children: ReactNode
}

/**
 * Shared native `<dialog>` modal container opened via `showModal()` in the Top Layer
 * with declarative `closedby` dismissal policy.
 */
export function ModalDialog({
  dialogClassName,
  role,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  autoFocusDialog = true,
  closedBy = 'any',
  isDismissDisabled = false,
  testId,
  onClose,
  children
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const onCloseRef = useRef(onClose)
  const isDismissDisabledRef = useRef(isDismissDisabled)
  const isUnmountingRef = useRef(false)
  onCloseRef.current = onClose
  isDismissDisabledRef.current = isDismissDisabled

  const effectiveClosedBy: ModalDialogClosedBy = isDismissDisabled ? 'none' : closedBy

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    isUnmountingRef.current = false
    if (!dialog.open) {
      dialog.showModal()
    }
    return () => {
      isUnmountingRef.current = true
      if (dialog.open) {
        dialog.close()
      }
    }
  }, [])

  useLayoutEffect(() => {
    if (autoFocusDialog) {
      dialogRef.current?.focus()
    }
  }, [autoFocusDialog])

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>): void => {
    event.preventDefault()
    if (isDismissDisabledRef.current) {
      return
    }
    onCloseRef.current()
  }

  const handleNativeClose = (): void => {
    if (isUnmountingRef.current) {
      return
    }
    if (isDismissDisabledRef.current) {
      const dialog = dialogRef.current
      if (dialog && !dialog.open) {
        dialog.showModal()
      }
      return
    }
    onCloseRef.current()
  }

  return (
    <dialog
      ref={dialogRef}
      className={['modal-dialog', dialogClassName].filter(Boolean).join(' ')}
      role={role}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      data-testid={testId}
      tabIndex={autoFocusDialog ? -1 : undefined}
      {...({ closedby: effectiveClosedBy } as Record<string, string>)}
      onCancel={handleCancel}
      onClose={handleNativeClose}
    >
      {children}
    </dialog>
  )
}
