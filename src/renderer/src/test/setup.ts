import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

const EMPTY_DOM_RECT: DOMRect = {
  x: 0,
  y: 0,
  top: 0,
  left: 0,
  bottom: 0,
  right: 0,
  width: 0,
  height: 0,
  toJSON: () => ({})
}

function createEmptyDOMRectList(): DOMRectList {
  return {
    length: 0,
    item: () => null,
    [Symbol.iterator]: function* () {}
  } as DOMRectList
}

if (typeof Range !== 'undefined') {
  if (typeof Range.prototype.getBoundingClientRect !== 'function') {
    Range.prototype.getBoundingClientRect = () => EMPTY_DOM_RECT
  }
  if (typeof Range.prototype.getClientRects !== 'function') {
    Range.prototype.getClientRects = createEmptyDOMRectList
  }
}

if (typeof Element !== 'undefined' && typeof Element.prototype.getClientRects !== 'function') {
  Element.prototype.getClientRects = createEmptyDOMRectList
}

if (typeof document !== 'undefined' && typeof document.elementFromPoint !== 'function') {
  document.elementFromPoint = () => null
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
}

type TopLayerEntry =
  | { kind: 'dialog'; el: HTMLDialogElement }
  | { kind: 'popover'; el: HTMLElement; source: Element | null }

const openTopLayerStack: TopLayerEntry[] = []

function isAutoPopover(el: HTMLElement): boolean {
  const value = el.getAttribute('popover')
  if (value === null) return false
  const normalized = value.toLowerCase()
  return normalized === '' || normalized === 'auto'
}

function removeTopLayerEntry(el: HTMLElement): void {
  const idx = openTopLayerStack.findIndex((entry) => entry.el === el)
  if (idx !== -1) {
    openTopLayerStack.splice(idx, 1)
  }
}

function isEntryOpenInTopLayer(el: HTMLElement): boolean {
  return openTopLayerStack.some((entry) => entry.el === el)
}

function pruneDisconnectedTopLayer(): void {
  for (let i = openTopLayerStack.length - 1; i >= 0; i -= 1) {
    const entry = openTopLayerStack[i]
    if (!entry.el.isConnected || (entry.kind === 'dialog' && !entry.el.open)) {
      openTopLayerStack.splice(i, 1)
    }
  }
}

function requestCloseModalDialog(dialog: HTMLDialogElement): void {
  const cancelEvent = new Event('cancel', { cancelable: true })
  const notCanceled = dialog.dispatchEvent(cancelEvent)
  if (notCanceled && dialog.open) {
    dialog.close()
  }
}

function isClickOutsideDialogRect(dialog: HTMLDialogElement, event: MouseEvent): boolean {
  const rect = dialog.getBoundingClientRect()
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
}

if (typeof HTMLDialogElement !== 'undefined') {
  const boundDialogLightDismiss = new WeakSet<HTMLDialogElement>()

  if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
    HTMLDialogElement.prototype.showModal = function showModal(): void {
      if (!this.open) {
        this.setAttribute('open', '')
      }
      removeTopLayerEntry(this)
      openTopLayerStack.push({ kind: 'dialog', el: this })

      if (!boundDialogLightDismiss.has(this)) {
        boundDialogLightDismiss.add(this)
        this.addEventListener('click', (event) => {
          if (event.target !== this || !isEntryOpenInTopLayer(this)) return
          if (this.getAttribute('closedby')?.toLowerCase() !== 'any') return
          if (!isClickOutsideDialogRect(this, event)) return
          requestCloseModalDialog(this)
        })
      }
    }
  }
  if (typeof HTMLDialogElement.prototype.close !== 'function') {
    HTMLDialogElement.prototype.close = function close(returnValue?: string): void {
      removeTopLayerEntry(this)
      if (!this.open) return
      if (returnValue !== undefined) {
        this.returnValue = returnValue
      }
      this.removeAttribute('open')
      this.dispatchEvent(new Event('close'))
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.key !== 'Escape' || event.isComposing) return
      pruneDisconnectedTopLayer()
      const topEntry = openTopLayerStack[openTopLayerStack.length - 1]
      if (!topEntry) return
      if (topEntry.kind === 'popover') {
        event.preventDefault()
        topEntry.el.hidePopover()
        return
      }
      if (topEntry.el.getAttribute('closedby')?.toLowerCase() === 'none') return
      event.preventDefault()
      requestCloseModalDialog(topEntry.el)
    })
  }
}

if (typeof HTMLElement !== 'undefined') {
  const needsShowStub = typeof HTMLElement.prototype.showPopover !== 'function'
  const needsHideStub = typeof HTMLElement.prototype.hidePopover !== 'function'

  if (needsShowStub || needsHideStub) {
    const openPopovers = new WeakSet<HTMLElement>()
    const savedDisplay = new WeakMap<HTMLElement, { value: string; priority: string }>()
    const dispatchToggle = (
      target: HTMLElement,
      oldState: 'closed' | 'open',
      newState: 'closed' | 'open',
      source: Element | null = null
    ): void => {
      const event = new Event('toggle')
      Object.defineProperties(event, {
        oldState: { value: oldState },
        newState: { value: newState },
        source: { value: source }
      })
      target.dispatchEvent(event)
    }

    const handleOutsidePopoverPointer = (event: Event): void => {
      pruneDisconnectedTopLayer()
      const target = event.target instanceof Node ? event.target : null
      for (let i = openTopLayerStack.length - 1; i >= 0; i -= 1) {
        const entry = openTopLayerStack[i]
        if (entry.kind !== 'popover') continue
        const insidePopover = target !== null && entry.el.contains(target)
        const insideSource =
          target !== null && entry.source !== null && entry.source.contains(target)
        if (!insidePopover && !insideSource) {
          entry.el.hidePopover()
        }
      }
    }

    if (needsShowStub) {
      HTMLElement.prototype.showPopover = function showPopover(options?: {
        source?: HTMLElement
      }): void {
        if (openPopovers.has(this)) return
        const source = options?.source ?? null
        openPopovers.add(this)
        // jsdom 31 applies UA `[popover]:not(:popover-open) { display: none; }` without implementing :popover-open
        if (typeof getComputedStyle === 'function' && getComputedStyle(this).display === 'none') {
          savedDisplay.set(this, {
            value: this.style.getPropertyValue('display'),
            priority: this.style.getPropertyPriority('display')
          })
          this.style.setProperty('display', 'block')
        }
        if (isAutoPopover(this)) {
          pruneDisconnectedTopLayer()
          openTopLayerStack.push({ kind: 'popover', el: this, source })
        }
        dispatchToggle(this, 'closed', 'open', source)
      }
    }
    if (needsHideStub) {
      HTMLElement.prototype.hidePopover = function hidePopover(): void {
        if (!openPopovers.has(this)) return
        openPopovers.delete(this)
        removeTopLayerEntry(this)
        const prev = savedDisplay.get(this)
        if (prev) {
          savedDisplay.delete(this)
          if (prev.value) {
            this.style.setProperty('display', prev.value, prev.priority)
          } else {
            this.style.removeProperty('display')
          }
        }
        dispatchToggle(this, 'open', 'closed', null)
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('pointerdown', handleOutsidePopoverPointer, true)
      document.addEventListener('mousedown', handleOutsidePopoverPointer, true)
    }
  }
}

afterEach(() => {
  cleanup()
  openTopLayerStack.length = 0
})
