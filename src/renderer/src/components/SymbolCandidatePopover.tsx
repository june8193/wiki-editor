import type { SymbolCandidateMatch } from '@shared/symbol'
import { AnchoredPopover } from './AnchoredPopover'

export interface SymbolCandidatePopoverState {
  symbolName: string
  candidates: readonly SymbolCandidateMatch[]
  x: number
  y: number
}

export interface SymbolNotFoundTooltipState {
  symbolName: string
  x: number
  y: number
}

interface SymbolCandidatePopoverProps {
  popover: SymbolCandidatePopoverState | null
  notFoundNotice: SymbolNotFoundTooltipState | null
  onSelectCandidate: (candidate: SymbolCandidateMatch) => void
  onDismiss: () => void
}

export function SymbolCandidatePopover({
  popover,
  notFoundNotice,
  onSelectCandidate,
  onDismiss
}: SymbolCandidatePopoverProps) {
  if (popover) {
    return (
      <AnchoredPopover
        point={{ x: popover.x, y: popover.y + 12 }}
        className="symbol-candidate-popover"
        role="dialog"
        ariaLabel={`${popover.symbolName} 선언 후보 선택`}
        testId="symbol-candidate-popover"
        onDismiss={onDismiss}
      >
        <div className="symbol-candidate-popover-header">
          <span>선언 후보 ({popover.candidates.length})</span>
          <span className="symbol-candidate-popover-name">{popover.symbolName}</span>
        </div>
        <div className="symbol-candidate-popover-list" role="listbox">
          {popover.candidates.map((candidate, index) => (
            <button
              key={`${candidate.path}:${candidate.lineNumber}:${index}`}
              type="button"
              role="option"
              aria-selected={index === 0}
              className="symbol-candidate-item"
              onClick={() => onSelectCandidate(candidate)}
            >
              <span className="symbol-candidate-location">
                {candidate.path}:{candidate.lineNumber}
              </span>
              <span className="symbol-candidate-line">{candidate.lineText.trim()}</span>
            </button>
          ))}
        </div>
      </AnchoredPopover>
    )
  }

  if (notFoundNotice) {
    return (
      <AnchoredPopover
        point={{ x: notFoundNotice.x, y: notFoundNotice.y + 14 }}
        popoverMode="manual"
        className="symbol-not-found-tooltip"
        role="status"
        testId="symbol-not-found-tooltip"
      >
        &quot;{notFoundNotice.symbolName}&quot; 선언을 찾을 수 없습니다.
      </AnchoredPopover>
    )
  }

  return null
}
