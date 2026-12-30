import { describe, expect, it, vi } from 'vitest'

describe('jsdom native dialog and popover stubs', () => {
  it('supports HTMLDialogElement.showModal() and close() with open state and close event', () => {
    const dialog = document.createElement('dialog')
    document.body.appendChild(dialog)
    const onClose = vi.fn()
    dialog.addEventListener('close', onClose)

    expect(dialog.open).toBe(false)
    dialog.showModal()
    expect(dialog.open).toBe(true)
    expect(dialog.hasAttribute('open')).toBe(true)

    dialog.close('confirmed')
    expect(dialog.open).toBe(false)
    expect(dialog.hasAttribute('open')).toBe(false)
    expect(dialog.returnValue).toBe('confirmed')
    expect(onClose).toHaveBeenCalledTimes(1)

    // Calling close() when already closed does not fire another close event
    dialog.close()
    expect(onClose).toHaveBeenCalledTimes(1)
    dialog.remove()
  })

  it('dispatches cancel on Escape only for the topmost modal dialog and respects closedby', () => {
    const lower = document.createElement('dialog')
    const upper = document.createElement('dialog')
    lower.setAttribute('closedby', 'any')
    upper.setAttribute('closedby', 'closerequest')
    document.body.append(lower, upper)

    const lowerCancel = vi.fn()
    const upperCancel = vi.fn()
    lower.addEventListener('cancel', lowerCancel)
    upper.addEventListener('cancel', upperCancel)

    lower.showModal()
    upper.showModal()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(upperCancel).toHaveBeenCalledTimes(1)
    expect(upper.open).toBe(false)
    expect(lowerCancel).not.toHaveBeenCalled()
    expect(lower.open).toBe(true)

    // Preventing cancel keeps dialog open
    const preventClose = (event: Event): void => event.preventDefault()
    lower.addEventListener('cancel', preventClose)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(lowerCancel).toHaveBeenCalledTimes(1)
    expect(lower.open).toBe(true)
    lower.removeEventListener('cancel', preventClose)

    // closedby="none" blocks Escape completely
    lower.setAttribute('closedby', 'none')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(lowerCancel).toHaveBeenCalledTimes(1)
    expect(lower.open).toBe(true)

    lower.close()
    lower.remove()
    upper.remove()
  })

  it('supports light dismiss on outside click only when closedby="any"', () => {
    const anyDialog = document.createElement('dialog')
    anyDialog.setAttribute('closedby', 'any')
    const reqDialog = document.createElement('dialog')
    reqDialog.setAttribute('closedby', 'closerequest')
    const rect = { x: 100, y: 100, top: 100, left: 100, right: 300, bottom: 200, width: 200, height: 100, toJSON: () => ({}) }
    anyDialog.getBoundingClientRect = () => rect
    reqDialog.getBoundingClientRect = () => rect
    document.body.append(anyDialog, reqDialog)

    reqDialog.showModal()
    reqDialog.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
    expect(reqDialog.open).toBe(true)
    reqDialog.close()

    anyDialog.showModal()
    // Inside rect does not close
    anyDialog.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 150, clientY: 150 }))
    expect(anyDialog.open).toBe(true)
    // Outside rect fires cancel and closes
    anyDialog.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
    expect(anyDialog.open).toBe(false)

    anyDialog.remove()
    reqDialog.remove()
  })

  it('supports HTMLElement.showPopover() and hidePopover() with state and toggle events', () => {
    const el = document.createElement('div')
    el.setAttribute('popover', 'auto')
    document.body.appendChild(el)
    const states: Array<{ oldState?: string; newState?: string }> = []
    el.addEventListener('toggle', (event) => {
      const toggle = event as Event & { oldState?: string; newState?: string }
      states.push({ oldState: toggle.oldState, newState: toggle.newState })
    })

    el.showPopover()
    expect(states).toEqual([{ oldState: 'closed', newState: 'open' }])

    // Calling showPopover() again while open is a no-op
    el.showPopover()
    expect(states).toHaveLength(1)

    el.hidePopover()
    expect(states).toEqual([
      { oldState: 'closed', newState: 'open' },
      { oldState: 'open', newState: 'closed' }
    ])

    // Calling hidePopover() again while closed is a no-op
    el.hidePopover()
    expect(states).toHaveLength(2)
    el.remove()
  })

  it('supports showPopover({ source }), outside click light-dismiss (excluding source), and Escape dismissal for popover="auto"', () => {
    const trigger = document.createElement('button')
    const popover = document.createElement('div')
    popover.setAttribute('popover', 'auto')
    const outside = document.createElement('div')
    document.body.append(trigger, popover, outside)

    const toggleEvents: Array<{ oldState?: string; newState?: string; source?: Element | null }> = []
    popover.addEventListener('toggle', (event) => {
      const toggle = event as Event & { oldState?: string; newState?: string; source?: Element | null }
      toggleEvents.push({ oldState: toggle.oldState, newState: toggle.newState, source: toggle.source })
    })

    popover.showPopover({ source: trigger })
    expect(toggleEvents).toEqual([{ oldState: 'closed', newState: 'open', source: trigger }])

    // Clicking inside source trigger or popover does not light-dismiss
    trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    popover.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(toggleEvents).toHaveLength(1)

    // Clicking outside light-dismisses
    outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(toggleEvents).toHaveLength(2)
    expect(toggleEvents[1]).toMatchObject({ oldState: 'open', newState: 'closed' })

    // Escape closes topmost open auto popover
    popover.showPopover({ source: trigger })
    expect(toggleEvents).toHaveLength(3)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(toggleEvents).toHaveLength(4)
    expect(toggleEvents[3]).toMatchObject({ oldState: 'open', newState: 'closed' })

    trigger.remove()
    popover.remove()
    outside.remove()
  })

  it('closes the most recently opened top-layer overlay first on Escape (dialog vs popover)', () => {
    const popover = document.createElement('div')
    popover.setAttribute('popover', 'auto')
    const dialog = document.createElement('dialog')
    dialog.setAttribute('closedby', 'closerequest')
    document.body.append(popover, dialog)

    const popoverToggle = vi.fn()
    popover.addEventListener('toggle', (event) => {
      popoverToggle((event as Event & { newState?: string }).newState)
    })

    // Popover opened first, then modal dialog -> Escape closes dialog first
    popover.showPopover()
    dialog.showModal()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(dialog.open).toBe(false)
    expect(popoverToggle).toHaveBeenCalledTimes(1)

    // Next Escape closes the popover beneath it
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(popoverToggle).toHaveBeenLastCalledWith('closed')

    popover.remove()
    dialog.remove()
  })
})
