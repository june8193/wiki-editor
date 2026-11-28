import { useEffect, useMemo, useState } from 'react'
import type { CodeParser } from '../editor/codeBlockHighlight'
import { loadDiffLanguageParser, resolveDiffLanguageParserSync } from '../utils/diffSyntaxHighlight'

/**
 * Resolves a Lezer language parser synchronously when bundled/cached, or loads it
 * asynchronously with cancellation protection when `filePath` or `enabled` changes.
 */
export function useCodeLanguageParser(
  filePath: string | null | undefined,
  enabled = true
): CodeParser | null {
  const targetPath = enabled && filePath ? filePath : ''

  const syncResolution = useMemo(
    () =>
      targetPath
        ? resolveDiffLanguageParserSync(targetPath)
        : { parser: null, needsAsyncLoad: false },
    [targetPath]
  )

  const [loadedState, setLoadedState] = useState<{
    path: string
    parser: CodeParser | null
  }>({ path: '', parser: null })

  useEffect(() => {
    if (!targetPath || !syncResolution.needsAsyncLoad) {
      return
    }
    let cancelled = false
    const requestedPath = targetPath
    void loadDiffLanguageParser(requestedPath).then((parser) => {
      if (!cancelled) {
        setLoadedState({ path: requestedPath, parser })
      }
    })
    return () => {
      cancelled = true
    }
  }, [targetPath, syncResolution.needsAsyncLoad])

  if (!targetPath) {
    return null
  }
  return (
    syncResolution.parser ?? (loadedState.path === targetPath ? loadedState.parser : null)
  )
}
