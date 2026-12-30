import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react'
import { AnchoredPopover, type PopoverDismissReason } from './AnchoredPopover'

export type TitleBarMenuItem =
  | {
      kind: 'item'
      id: string
      label: string
      shortcut?: string
      onSelect: () => void
    }
  | {
      kind: 'separator'
      id: string
    }

export interface TitleBarMenuGroup {
  id: string
  label: string
  items: readonly TitleBarMenuItem[]
}

export interface TitleBarProps {
  title: string
  menus?: readonly TitleBarMenuGroup[]
  isMenuDisabled?: boolean
  isMacOS?: boolean
}

type ActionMenuItem = Extract<TitleBarMenuItem, { kind: 'item' }>

function getActionItems(menu: TitleBarMenuGroup | null | undefined): ActionMenuItem[] {
  if (!menu) return []
  return menu.items.filter((item): item is ActionMenuItem => item.kind === 'item')
}

function detectMacOS(): boolean {
  return typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent || '')
}

interface TitleBarMenuSlotProps {
  menu: TitleBarMenuGroup
  isOpen: boolean
  isTabStop: boolean
  isDisabled: boolean
  isInstantSwitch: boolean
  registerTrigger: (menuId: string, node: HTMLButtonElement | null) => void
  registerItem: (index: number, node: HTMLButtonElement | null) => void
  onToggle: (menuId: string) => void
  onHoverSwitch: (menuId: string) => void
  onFocusTrigger: (menuId: string) => void
  onHoverItem: (index: number) => void
  onSelectItem: (item: ActionMenuItem) => void
  onDismiss: (menuId: string, reason: PopoverDismissReason) => void
}

function TitleBarMenuSlot({
  menu,
  isOpen,
  isTabStop,
  isDisabled,
  isInstantSwitch,
  registerTrigger,
  registerItem,
  onToggle,
  onHoverSwitch,
  onFocusTrigger,
  onHoverItem,
  onSelectItem,
  onDismiss
}: TitleBarMenuSlotProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  let actionIndex = -1

  return (
    <div className="app-titlebar-menu-group">
      <button
        ref={(node) => {
          triggerRef.current = node
          registerTrigger(menu.id, node)
        }}
        type="button"
        role="menuitem"
        tabIndex={isTabStop ? 0 : -1}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        disabled={isDisabled}
        className={`app-titlebar-menu-trigger${isOpen ? ' is-open' : ''}`}
        onFocus={() => onFocusTrigger(menu.id)}
        onClick={() => onToggle(menu.id)}
        onMouseEnter={() => onHoverSwitch(menu.id)}
      >
        {menu.label}
      </button>
      {isOpen && (
        <AnchoredPopover
          anchorRef={triggerRef}
          placement="block-end-start"
          className="app-titlebar-dropdown"
          role="menu"
          ariaLabel={menu.label}
          instantSwitch={isInstantSwitch}
          onDismiss={(reason) => onDismiss(menu.id, reason)}
        >
          {menu.items.map((item) => {
            if (item.kind === 'separator') {
              return (
                <div
                  key={item.id}
                  className="app-titlebar-dropdown-separator"
                  role="separator"
                />
              )
            }
            actionIndex += 1
            const currentActionIndex = actionIndex
            return (
              <button
                key={item.id}
                ref={(node) => registerItem(currentActionIndex, node)}
                type="button"
                role="menuitem"
                className="app-titlebar-dropdown-item"
                onMouseEnter={() => onHoverItem(currentActionIndex)}
                onClick={() => onSelectItem(item)}
              >
                <span>{item.label}</span>
                {item.shortcut && (
                  <span className="app-titlebar-dropdown-shortcut">{item.shortcut}</span>
                )}
              </button>
            )
          })}
        </AnchoredPopover>
      )}
    </div>
  )
}

/**
 * Custom 32px draggable title bar integrating optional left application dropdown menus (Main Window),
 * centered window title with version, and space on the right for Windows native titleBarOverlay controls.
 */
export function TitleBar({ title, menus, isMenuDisabled = false, isMacOS }: TitleBarProps) {
  const resolvedIsMacOS = isMacOS ?? detectMacOS()
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [activeTriggerId, setActiveTriggerId] = useState<string | null>(menus?.[0]?.id ?? null)
  const [focusedItemIndex, setFocusedItemIndex] = useState<number>(-1)
  const [isInstantSwitch, setIsInstantSwitch] = useState<boolean>(false)
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])

  const resolvedActiveTriggerId =
    menus && menus.some((menu) => menu.id === activeTriggerId)
      ? activeTriggerId
      : (menus?.[0]?.id ?? null)

  const openMenu = menus?.find((menu) => menu.id === openMenuId) ?? null
  const actionItems = getActionItems(openMenu)

  const closeMenu = useCallback((restoreTriggerId?: string): void => {
    setOpenMenuId(null)
    setFocusedItemIndex(-1)
    setIsInstantSwitch(false)
    if (restoreTriggerId) {
      setActiveTriggerId(restoreTriggerId)
      triggerRefs.current[restoreTriggerId]?.focus()
    }
  }, [])

  useEffect(() => {
    if (isMenuDisabled && openMenuId !== null) {
      closeMenu()
    }
  }, [closeMenu, isMenuDisabled, openMenuId])

  useEffect(() => {
    if (openMenuId === null) return

    const handleWindowBlur = (): void => {
      closeMenu()
    }

    window.addEventListener('blur', handleWindowBlur)
    return () => {
      window.removeEventListener('blur', handleWindowBlur)
    }
  }, [closeMenu, openMenuId])

  useEffect(() => {
    if (openMenuId === null || focusedItemIndex < 0) return
    itemRefs.current[focusedItemIndex]?.focus()
  }, [focusedItemIndex, openMenuId])

  const registerTrigger = useCallback((menuId: string, node: HTMLButtonElement | null): void => {
    triggerRefs.current[menuId] = node
  }, [])

  const registerItem = useCallback((index: number, node: HTMLButtonElement | null): void => {
    itemRefs.current[index] = node
  }, [])

  const handleToggleMenu = useCallback(
    (menuId: string): void => {
      if (isMenuDisabled) return
      setActiveTriggerId(menuId)
      setIsInstantSwitch(false)
      setOpenMenuId((prev) => (prev === menuId ? null : menuId))
      setFocusedItemIndex(-1)
    },
    [isMenuDisabled]
  )

  const handleHoverSwitch = useCallback(
    (menuId: string): void => {
      if (isMenuDisabled || openMenuId === null || openMenuId === menuId) return
      setActiveTriggerId(menuId)
      setIsInstantSwitch(true)
      setOpenMenuId(menuId)
      setFocusedItemIndex(-1)
      triggerRefs.current[menuId]?.focus({ preventScroll: true })
    },
    [isMenuDisabled, openMenuId]
  )

  const handleSelectItem = useCallback(
    (item: ActionMenuItem): void => {
      closeMenu()
      item.onSelect()
    },
    [closeMenu]
  )

  const handleDismiss = useCallback(
    (menuId: string, reason: PopoverDismissReason): void => {
      if (openMenuId !== menuId) return
      closeMenu(reason === 'escape' ? menuId : undefined)
    },
    [closeMenu, openMenuId]
  )

  const handleMenuBarKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (!menus || menus.length === 0 || isMenuDisabled) return

    if (event.key === 'Tab') {
      if (openMenuId !== null) {
        const trigger = triggerRefs.current[openMenuId]
        const wasInsideMenu = !menus.some((menu) => triggerRefs.current[menu.id] === document.activeElement)
        if (wasInsideMenu && trigger) {
          // Move focus back to the trigger before unmounting the menuitem so native Tab advances cleanly.
          trigger.focus({ preventScroll: true })
        }
        closeMenu()
      }
      return
    }

    if (event.key === 'Escape') {
      if (openMenuId !== null) {
        event.preventDefault()
        closeMenu(openMenuId)
      }
      return
    }

    const activeElementIndex = menus.findIndex(
      (menu) => triggerRefs.current[menu.id] === document.activeElement
    )
    const openIndex = openMenuId !== null ? menus.findIndex((menu) => menu.id === openMenuId) : -1
    const fallbackIndex = menus.findIndex((menu) => menu.id === resolvedActiveTriggerId)
    const currentMenuIndex =
      openIndex >= 0 ? openIndex : activeElementIndex >= 0 ? activeElementIndex : fallbackIndex

    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      if (currentMenuIndex < 0) return
      event.preventDefault()
      const delta = event.key === 'ArrowRight' ? 1 : -1
      const nextMenu = menus[(currentMenuIndex + delta + menus.length) % menus.length]
      setActiveTriggerId(nextMenu.id)
      setFocusedItemIndex(-1)
      if (openMenuId !== null) {
        setIsInstantSwitch(true)
        setOpenMenuId(nextMenu.id)
      }
      triggerRefs.current[nextMenu.id]?.focus({ preventScroll: true })
      return
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      if (openMenuId === null) {
        const targetMenu = menus[currentMenuIndex >= 0 ? currentMenuIndex : 0]
        const targetItems = getActionItems(targetMenu)
        event.preventDefault()
        setActiveTriggerId(targetMenu.id)
        setIsInstantSwitch(false)
        setOpenMenuId(targetMenu.id)
        if (targetItems.length > 0) {
          setFocusedItemIndex(
            event.key === 'ArrowUp' || event.key === 'End' ? targetItems.length - 1 : 0
          )
        }
        return
      }

      if (actionItems.length === 0) return
      event.preventDefault()
      if (event.key === 'Home') {
        setFocusedItemIndex(0)
      } else if (event.key === 'End') {
        setFocusedItemIndex(actionItems.length - 1)
      } else {
        const delta = event.key === 'ArrowDown' ? 1 : -1
        const nextIndex =
          focusedItemIndex < 0
            ? event.key === 'ArrowDown'
              ? 0
              : actionItems.length - 1
            : (focusedItemIndex + delta + actionItems.length) % actionItems.length
        setFocusedItemIndex(nextIndex)
      }
      return
    }

    if (event.key === 'Enter' || event.key === ' ') {
      if (openMenuId !== null && focusedItemIndex >= 0 && focusedItemIndex < actionItems.length) {
        event.preventDefault()
        handleSelectItem(actionItems[focusedItemIndex])
      }
    }
  }

  return (
    <div className={`app-titlebar${resolvedIsMacOS ? ' is-macos' : ''}`}>
      <div className="app-titlebar-title" title={title}>
        <span className="app-titlebar-title-text">{title}</span>
      </div>
      {menus && menus.length > 0 && (
        <nav
          className="app-titlebar-menus"
          role="menubar"
          aria-label="애플리케이션 메뉴"
          onKeyDown={handleMenuBarKeyDown}
        >
          {menus.map((menu) => (
            <TitleBarMenuSlot
              key={menu.id}
              menu={menu}
              isOpen={openMenuId === menu.id && !isMenuDisabled}
              isTabStop={resolvedActiveTriggerId === menu.id}
              isDisabled={isMenuDisabled}
              isInstantSwitch={isInstantSwitch}
              registerTrigger={registerTrigger}
              registerItem={registerItem}
              onToggle={handleToggleMenu}
              onHoverSwitch={handleHoverSwitch}
              onFocusTrigger={setActiveTriggerId}
              onHoverItem={setFocusedItemIndex}
              onSelectItem={handleSelectItem}
              onDismiss={handleDismiss}
            />
          ))}
        </nav>
      )}
    </div>
  )
}
