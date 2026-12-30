import { AnchoredPopover } from './AnchoredPopover'

export interface SymbolContextMenuViewState {
  symbolName: string
  x: number
  y: number
}

interface SymbolContextMenuProps {
  menu: SymbolContextMenuViewState | null
  onGoToDefinition: () => void
  onFindReferences: () => void
  onDismiss: () => void
}

/**
 * Right-click context menu for code identifiers in Raw code, Diff, and Snapshot viewers.
 */
export function SymbolContextMenu({
  menu,
  onGoToDefinition,
  onFindReferences,
  onDismiss
}: SymbolContextMenuProps) {
  if (!menu) {
    return null
  }

  return (
    <AnchoredPopover
      point={{ x: menu.x, y: menu.y }}
      role="menu"
      ariaLabel={`${menu.symbolName} 심볼 메뉴`}
      testId="symbol-context-menu"
      className="tree-context-menu"
      onDismiss={onDismiss}
    >
      <button
        type="button"
        role="menuitem"
        className="context-menu-item"
        onClick={onGoToDefinition}
      >
        정의로 이동
      </button>
      <button
        type="button"
        role="menuitem"
        className="context-menu-item"
        onClick={onFindReferences}
      >
        레퍼런스 찾기
      </button>
    </AnchoredPopover>
  )
}
