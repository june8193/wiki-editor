import { useEffect, useRef, useSyncExternalStore } from 'react'
import { ConfigStore, type ConfigStoreOptions } from '../stores/ConfigStore'
import { useWikiApi } from './useWikiApi'

type UseConfigControllerOptions = Omit<ConfigStoreOptions, 'configApi'>

/**
 * React binding hook over `ConfigStore` managing lifecycle, theme DOM sync, and snapshot subscription.
 */
export function useConfigController(options: UseConfigControllerOptions) {
  const wikiApi = useWikiApi()
  const callbacksRef = useRef(options)
  callbacksRef.current = options

  const storeRef = useRef<ConfigStore | null>(null)
  if (!storeRef.current) {
    storeRef.current = new ConfigStore({
      configApi: wikiApi.config,
      onError: (message, error) => callbacksRef.current.onError(message, error),
      onExternalConfigCommitted: () => callbacksRef.current.onExternalConfigCommitted?.(),
      onInitialConfigLoaded: (config) => callbacksRef.current.onInitialConfigLoaded?.(config)
    })
  }
  const store = storeRef.current
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)

  useEffect(() => store.start(), [store])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', snapshot.config.theme)
  }, [snapshot.config.theme])

  return { store, snapshot }
}
