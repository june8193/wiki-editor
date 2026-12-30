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

if (typeof HTMLDialogElement !== 'undefined') {
  if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
    HTMLDialogElement.prototype.showModal = function showModal(): void {
      if (!this.open) {
        this.setAttribute('open', '')
      }
    }
  }
  if (typeof HTMLDialogElement.prototype.close !== 'function') {
    HTMLDialogElement.prototype.close = function close(returnValue?: string): void {
      if (!this.open) return
      if (returnValue !== undefined) {
        this.returnValue = returnValue
      }
      this.removeAttribute('open')
      this.dispatchEvent(new Event('close'))
    }
  }
}

if (typeof HTMLElement !== 'undefined') {
  const openPopovers = new WeakSet<HTMLElement>()
  const dispatchToggle = (target: HTMLElement, oldState: 'closed' | 'open', newState: 'closed' | 'open'): void => {
    const event = new Event('toggle')
    Object.defineProperties(event, {
      oldState: { value: oldState },
      newState: { value: newState }
    })
    target.dispatchEvent(event)
  }

  if (typeof HTMLElement.prototype.showPopover !== 'function') {
    HTMLElement.prototype.showPopover = function showPopover(): void {
      if (openPopovers.has(this)) return
      openPopovers.add(this)
      dispatchToggle(this, 'closed', 'open')
    }
  }
  if (typeof HTMLElement.prototype.hidePopover !== 'function') {
    HTMLElement.prototype.hidePopover = function hidePopover(): void {
      if (!openPopovers.has(this)) return
      openPopovers.delete(this)
      dispatchToggle(this, 'open', 'closed')
    }
  }
}

afterEach(() => {
  cleanup()
})
