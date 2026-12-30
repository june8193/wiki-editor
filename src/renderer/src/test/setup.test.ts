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
})
