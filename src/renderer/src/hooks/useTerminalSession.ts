import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toErrorMessage } from '@shared/errors'
import type { WikiApi } from '@shared/ipc'
import {
  TERMINAL_DEFAULT_COLS,
  TERMINAL_DEFAULT_ROWS,
  type TerminalShellProfile
} from '@shared/terminal'
import type { TerminalTabState } from '../components/TerminalPanel'
import {
  clampToBounds,
  computeDynamicBounds,
  type DynamicBoundsSpec
} from './useViewportBounds'

const TERMINAL_DEFAULT_HEIGHT = 240
const TERMINAL_HEIGHT_BOUNDS_SPEC: DynamicBoundsSpec = {
  min: 120,
  maxCap: 640,
  viewportRatio: 0.7,
  defaultValue: TERMINAL_DEFAULT_HEIGHT,
  floorMax: true
}

export interface UseTerminalSessionOptions {
  wikiApi: WikiApi
  workspaceRootPath: string | null
  windowHeight: number
  defaultTerminalProfile?: string | null
}

/**
 * Manages integrated terminal panel visibility, height, multi-tab PTY sessions,
 * data/exit event routing, and clean session teardown on workspace switch.
 */
export function useTerminalSession({
  wikiApi,
  workspaceRootPath,
  windowHeight,
  defaultTerminalProfile = null
}: UseTerminalSessionOptions) {
  const heightBounds = useMemo(
    () => computeDynamicBounds(windowHeight, TERMINAL_HEIGHT_BOUNDS_SPEC),
    [windowHeight]
  )
  const [isOpen, setIsOpen] = useState(false)
  const [tabs, setTabs] = useState<TerminalTabState[]>([])
  const [activeTabId, setActiveTabId] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<TerminalShellProfile[]>([])
  const [rawHeight, setRawHeight] = useState(TERMINAL_DEFAULT_HEIGHT)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const height = clampToBounds(rawHeight, heightBounds, 0)

  const isOpenRef = useRef(isOpen)
  isOpenRef.current = isOpen
  const tabsRef = useRef(tabs)
  tabsRef.current = tabs
  const profilesRef = useRef(profiles)
  profilesRef.current = profiles
  const defaultProfileRef = useRef(defaultTerminalProfile)
  defaultProfileRef.current = defaultTerminalProfile
  const workspaceRootRef = useRef(workspaceRootPath)
  workspaceRootRef.current = workspaceRootPath
  const prevWorkspaceRootRef = useRef<string | null>(workspaceRootPath)
  const dataListenersRef = useRef<Set<(sessionId: string, data: string) => void>>(new Set())

  useEffect(() => {
    const terminalApi = wikiApi.terminal
    if (!terminalApi) return

    let active = true
    void terminalApi
      .listProfiles()
      .then((detected) => {
        if (!active) return
        setProfiles(detected)
      })
      .catch(() => undefined)

    const unsubData = terminalApi.onData((event) => {
      for (const listener of dataListenersRef.current) {
        listener(event.sessionId, event.data)
      }
    })
    const unsubExit = terminalApi.onExit((event) => {
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === event.sessionId
            ? { ...tab, isRunning: false, exitCode: event.exitCode }
            : tab
        )
      )
    })

    return () => {
      active = false
      unsubData()
      unsubExit()
    }
  }, [wikiApi])

  // Clear all terminal tabs and close PTY sessions when switching workspaces.
  useEffect(() => {
    if (prevWorkspaceRootRef.current === workspaceRootPath) {
      return
    }
    prevWorkspaceRootRef.current = workspaceRootPath

    const previousTabs = tabsRef.current
    for (const tab of previousTabs) {
      void wikiApi.terminal?.closeSession(tab.id).catch(() => undefined)
    }
    setTabs([])
    setActiveTabId(null)
    setIsOpen(false)
    setErrorMessage(null)
  }, [workspaceRootPath, wikiApi])

  const createNewTerminal = useCallback(
    async (profileId?: string): Promise<void> => {
      setIsOpen(true)
      setErrorMessage(null)

      const terminalApi = wikiApi.terminal
      if (!terminalApi) {
        setErrorMessage('터미널 API를 사용할 수 없습니다.')
        return
      }

      const startedRoot = workspaceRootRef.current
      try {
        let resolvedProfileId = profileId
        if (resolvedProfileId === undefined) {
          const configuredDefault = defaultProfileRef.current
          if (configuredDefault) {
            const availableProfiles =
              profilesRef.current.length > 0
                ? profilesRef.current
                : await terminalApi.listProfiles().catch(() => [] as TerminalShellProfile[])
            if (availableProfiles.some((profile) => profile.id === configuredDefault)) {
              resolvedProfileId = configuredDefault
            }
          }
        }
        const session = await terminalApi.createSession({
          profileId: resolvedProfileId,
          cols: TERMINAL_DEFAULT_COLS,
          rows: TERMINAL_DEFAULT_ROWS
        })
        if (startedRoot !== workspaceRootRef.current) {
          void terminalApi.closeSession(session.id).catch(() => undefined)
          return
        }
        const nextTab: TerminalTabState = {
          id: session.id,
          profileId: session.profileId,
          title: session.title,
          isRunning: session.isRunning,
          exitCode: null
        }
        setTabs((prev) => [...prev, nextTab])
        setActiveTabId(session.id)
      } catch (error: unknown) {
        if (startedRoot !== workspaceRootRef.current) {
          return
        }
        setErrorMessage(toErrorMessage(error, '터미널 세션을 시작하지 못했습니다.'))
      }
    },
    [wikiApi]
  )

  const toggleTerminal = useCallback((): void => {
    if (isOpenRef.current) {
      setIsOpen(false)
      return
    }
    setIsOpen(true)
    if (tabsRef.current.length === 0) {
      void createNewTerminal()
    }
  }, [createNewTerminal])

  const selectTab = useCallback((tabId: string): void => {
    setActiveTabId(tabId)
  }, [])

  const closeTab = useCallback(
    (tabId: string): void => {
      void wikiApi.terminal?.closeSession(tabId).catch(() => undefined)
      setTabs((prev) => {
        const index = prev.findIndex((tab) => tab.id === tabId)
        if (index < 0) return prev
        const nextTabs = prev.filter((tab) => tab.id !== tabId)
        setActiveTabId((currentActive) => {
          if (currentActive !== tabId) return currentActive
          if (nextTabs.length === 0) return null
          const fallback = nextTabs[Math.min(index, nextTabs.length - 1)]
          return fallback.id
        })
        if (nextTabs.length === 0) {
          setIsOpen(false)
        }
        return nextTabs
      })
    },
    [wikiApi]
  )

  const collapsePanel = useCallback((): void => {
    setIsOpen(false)
  }, [])

  const resizePanel = useCallback(
    (nextHeight: number): void => {
      setRawHeight(clampToBounds(nextHeight, heightBounds, 0))
    },
    [heightBounds]
  )

  const writeSession = useCallback(
    (sessionId: string, data: string): void => {
      void wikiApi.terminal?.write(sessionId, data).catch(() => undefined)
    },
    [wikiApi]
  )

  const resizeSession = useCallback(
    (sessionId: string, cols: number, rows: number): void => {
      void wikiApi.terminal?.resize(sessionId, cols, rows).catch(() => undefined)
    },
    [wikiApi]
  )

  const subscribeSessionData = useCallback(
    (listener: (sessionId: string, data: string) => void): (() => void) => {
      dataListenersRef.current.add(listener)
      return () => {
        dataListenersRef.current.delete(listener)
      }
    },
    []
  )

  return {
    isOpen,
    tabs,
    activeTabId,
    profiles,
    height,
    heightBounds,
    errorMessage,
    actions: {
      toggleTerminal,
      createNewTerminal,
      selectTab,
      closeTab,
      collapsePanel,
      resizePanel,
      writeSession,
      resizeSession,
      subscribeSessionData
    }
  }
}
