import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_APP_CONFIG, type AppConfig } from '@shared/config'
import { ConfigStore, type ConfigStoreApi } from './ConfigStore'

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function createFakeConfigApi(overrides?: Partial<ConfigStoreApi>) {
  const listeners = new Set<(config: AppConfig) => void>()
  const api = {
    get: vi.fn(async () => ({ ...DEFAULT_APP_CONFIG })),
    update: vi.fn(async (patch: Partial<AppConfig>) => ({ ...DEFAULT_APP_CONFIG, ...patch })),
    getConfigPath: vi.fn(async () => '/config/config.json'),
    toggleFavoriteWorkspace: vi.fn(async () => ({ ...DEFAULT_APP_CONFIG })),
    removeFavoriteWorkspace: vi.fn(async () => ({ ...DEFAULT_APP_CONFIG })),
    onChanged: vi.fn((listener: (config: AppConfig) => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }),
    ...overrides
  }
  return {
    api,
    emitChanged(config: AppConfig) {
      for (const listener of listeners) {
        listener(config)
      }
    },
    listenerCount: () => listeners.size
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

describe('ConfigStore', () => {
  it('loads initial config and path on start, ignores stale completions after dispose, and restarts cleanly', async () => {
    const firstGet = createDeferred<AppConfig>()
    const firstPath = createDeferred<string>()
    const secondGet = createDeferred<AppConfig>()
    const secondPath = createDeferred<string>()

    const getQueue = [firstGet, secondGet]
    const pathQueue = [firstPath, secondPath]
    const fake = createFakeConfigApi({
      get: vi.fn(() => getQueue.shift()!.promise),
      getConfigPath: vi.fn(() => pathQueue.shift()!.promise)
    })

    const onError = vi.fn()
    const onInitialConfigLoaded = vi.fn()
    const listener = vi.fn()

    const store = new ConfigStore({
      configApi: fake.api,
      onError,
      onInitialConfigLoaded
    })
    store.subscribe(listener)

    expect(store.getSnapshot()).toEqual({
      config: DEFAULT_APP_CONFIG,
      configPath: ''
    })

    const stopFirst = store.start()
    expect(fake.listenerCount()).toBe(1)

    stopFirst()
    expect(fake.listenerCount()).toBe(0)

    const loadedFirst: AppConfig = { ...DEFAULT_APP_CONFIG, theme: 'dark' }
    firstGet.resolve(loadedFirst)
    firstPath.resolve('/stale/config.json')
    await flushMicrotasks()

    expect(store.getSnapshot().config.theme).toBe('light')
    expect(store.getSnapshot().configPath).toBe('')
    expect(onInitialConfigLoaded).not.toHaveBeenCalled()

    const stopSecond = store.start()
    expect(fake.listenerCount()).toBe(1)

    const loadedSecond: AppConfig = { ...DEFAULT_APP_CONFIG, theme: 'dark', autoSave: true }
    secondGet.resolve(loadedSecond)
    secondPath.resolve('/real/config.json')
    await flushMicrotasks()

    expect(store.getSnapshot()).toEqual({
      config: loadedSecond,
      configPath: '/real/config.json'
    })
    expect(onInitialConfigLoaded).toHaveBeenCalledTimes(1)
    expect(onInitialConfigLoaded).toHaveBeenCalledWith(loadedSecond)
    expect(listener).toHaveBeenCalled()

    stopSecond()
    expect(fake.listenerCount()).toBe(0)
  })

  it('applies optimistic patch immediately, clears prior error, commits server value, and rolls back on failure', async () => {
    const firstUpdate = createDeferred<AppConfig>()
    const secondUpdate = createDeferred<AppConfig>()
    const queue = [firstUpdate, secondUpdate]
    const initial: AppConfig = { ...DEFAULT_APP_CONFIG, theme: 'light', autoSave: false }

    const fake = createFakeConfigApi({
      get: vi.fn(async () => initial),
      update: vi.fn(() => queue.shift()!.promise)
    })
    const onError = vi.fn()
    const store = new ConfigStore({ configApi: fake.api, onError })
    const stop = store.start()
    await flushMicrotasks()

    const firstPromise = store.update({ theme: 'dark' })
    expect(onError).toHaveBeenLastCalledWith(null)
    expect(store.getSnapshot().config.theme).toBe('dark')

    const committed: AppConfig = { ...initial, theme: 'dark', autoSaveDelayMs: 1500 }
    firstUpdate.resolve(committed)
    await expect(firstPromise).resolves.toBe(true)
    expect(store.getSnapshot().config).toEqual(committed)

    const secondPromise = store.update({ autoSave: true })
    expect(store.getSnapshot().config.autoSave).toBe(true)

    secondUpdate.reject(new Error('disk full'))
    await expect(secondPromise).resolves.toBe(false)
    expect(store.getSnapshot().config).toEqual(committed)
    expect(onError).toHaveBeenLastCalledWith('disk full', expect.any(Error))

    stop()
  })

  it('preserves latest mutation when an earlier update resolves stale or fails out of order', async () => {
    const m1 = createDeferred<AppConfig>()
    const m2 = createDeferred<AppConfig>()
    const m3 = createDeferred<AppConfig>()
    const queue = [m1, m2, m3]
    const initial: AppConfig = { ...DEFAULT_APP_CONFIG, theme: 'light', autoSave: false }

    const fake = createFakeConfigApi({
      get: vi.fn(async () => initial),
      update: vi.fn(() => queue.shift()!.promise)
    })
    const onError = vi.fn()
    const store = new ConfigStore({ configApi: fake.api, onError })
    const stop = store.start()
    await flushMicrotasks()

    const p1 = store.update({ theme: 'dark' })
    const p2 = store.update({ autoSave: true })
    expect(store.getSnapshot().config.theme).toBe('dark')
    expect(store.getSnapshot().config.autoSave).toBe(true)

    const m2Saved: AppConfig = { ...initial, theme: 'dark', autoSave: true }
    m2.resolve(m2Saved)
    await expect(p2).resolves.toBe(true)
    expect(store.getSnapshot().config).toEqual(m2Saved)

    // Stale M1 resolves late and must not regress UI or lastCommittedConfig
    const m1Stale: AppConfig = { ...initial, theme: 'dark', autoSave: false }
    m1.resolve(m1Stale)
    await expect(p1).resolves.toBe(true)
    expect(store.getSnapshot().config).toEqual(m2Saved)

    // Failing M3 must roll back to M2 (not stale M1)
    const p3 = store.update({ gitAutoFetch: false })
    expect(store.getSnapshot().config.gitAutoFetch).toBe(false)
    m3.reject(new Error('write error'))
    await expect(p3).resolves.toBe(false)
    expect(store.getSnapshot().config).toEqual(m2Saved)
    expect(onError).toHaveBeenLastCalledWith('write error', expect.any(Error))

    stop()
  })

  it('ignores earlier failure while a newer mutation is pending and rolls back to earlier commit when newer fails', async () => {
    const m1 = createDeferred<AppConfig>()
    const m2 = createDeferred<AppConfig>()
    const m3 = createDeferred<AppConfig>()
    const m4 = createDeferred<AppConfig>()
    const queue = [m1, m2, m3, m4]
    const initial: AppConfig = { ...DEFAULT_APP_CONFIG, theme: 'light', autoSave: false }

    const fake = createFakeConfigApi({
      get: vi.fn(async () => initial),
      update: vi.fn(() => queue.shift()!.promise)
    })
    const onError = vi.fn()
    const store = new ConfigStore({ configApi: fake.api, onError })
    const stop = store.start()
    await flushMicrotasks()

    // M1 fails while M2 is in flight -> no rollback, no error reported for M1
    const p1 = store.update({ theme: 'dark' })
    const p2 = store.update({ autoSave: true })
    m1.reject(new Error('stale failure'))
    await expect(p1).resolves.toBe(false)
    expect(store.getSnapshot().config.autoSave).toBe(true)
    expect(onError).not.toHaveBeenCalledWith('stale failure', expect.anything())

    const m2Saved: AppConfig = { ...initial, autoSave: true }
    m2.resolve(m2Saved)
    await expect(p2).resolves.toBe(true)

    // M3 commits, then M4 fails -> rolls back to M3's commit
    const p3 = store.update({ theme: 'dark' })
    const p4 = store.update({ gitAutoFetch: false })
    const m3Saved: AppConfig = { ...m2Saved, theme: 'dark' }
    m3.resolve(m3Saved)
    await expect(p3).resolves.toBe(true)
    expect(store.getSnapshot().config.gitAutoFetch).toBe(false)

    m4.reject(new Error('m4 failed'))
    await expect(p4).resolves.toBe(false)
    expect(store.getSnapshot().config).toEqual(m3Saved)
    expect(onError).toHaveBeenLastCalledWith('m4 failed', expect.any(Error))

    stop()
  })

  it('applies an earlier commit to UI when a newer mutation fails first and no updates remain in flight', async () => {
    const m1 = createDeferred<AppConfig>()
    const m2 = createDeferred<AppConfig>()
    const queue = [m1, m2]
    const initial: AppConfig = { ...DEFAULT_APP_CONFIG, theme: 'light', autoSave: false }

    const fake = createFakeConfigApi({
      get: vi.fn(async () => initial),
      update: vi.fn(() => queue.shift()!.promise)
    })
    const onError = vi.fn()
    const store = new ConfigStore({ configApi: fake.api, onError })
    const stop = store.start()
    await flushMicrotasks()

    const p1 = store.update({ theme: 'dark' })
    const p2 = store.update({ autoSave: true })

    // M2 fails first -> UI rolls back to initial while M1 is still in flight
    m2.reject(new Error('m2 failed'))
    await expect(p2).resolves.toBe(false)
    expect(store.getSnapshot().config).toEqual(initial)
    expect(onError).toHaveBeenLastCalledWith('m2 failed', expect.any(Error))

    // M1 then resolves -> no updates remain in flight, so UI must show M1's committed state
    const m1Saved: AppConfig = { ...initial, theme: 'dark' }
    m1.resolve(m1Saved)
    await expect(p1).resolves.toBe(true)
    expect(store.getSnapshot().config).toEqual(m1Saved)

    stop()
  })

  it('reconciles external config broadcasts without clobbering in-flight optimistic updates and ignores stale initial load', async () => {
    const initialGet = createDeferred<AppConfig>()
    const pendingUpdate = createDeferred<AppConfig>()
    const fake = createFakeConfigApi({
      get: vi.fn(() => initialGet.promise),
      update: vi.fn(() => pendingUpdate.promise)
    })
    const onError = vi.fn()
    const onExternalConfigCommitted = vi.fn()
    const store = new ConfigStore({
      configApi: fake.api,
      onError,
      onExternalConfigCommitted
    })
    const stop = store.start()

    // Broadcast arrives before initial get() resolves
    const external1: AppConfig = { ...DEFAULT_APP_CONFIG, theme: 'dark', showHeadingNumbers: false }
    fake.emitChanged(external1)
    expect(store.getSnapshot().config).toEqual(external1)
    expect(onExternalConfigCommitted).toHaveBeenCalledTimes(1)

    // Slow initial get() resolves after broadcast -> must not overwrite snapshot or lastCommittedConfig
    initialGet.resolve({ ...DEFAULT_APP_CONFIG, theme: 'light' })
    await flushMicrotasks()
    expect(store.getSnapshot().config).toEqual(external1)

    // Start local optimistic mutation
    const updatePromise = store.update({ autoSave: true })
    expect(store.getSnapshot().config.autoSave).toBe(true)

    // External broadcast arrives while mutation is in flight -> UI keeps optimistic autoSave,
    // but rollback baseline updates to external2
    const external2: AppConfig = { ...external1, gitAutoFetch: false }
    fake.emitChanged(external2)
    expect(store.getSnapshot().config.autoSave).toBe(true)
    expect(store.getSnapshot().config.gitAutoFetch).toBe(true)
    expect(onExternalConfigCommitted).toHaveBeenCalledTimes(2)

    // Failing mutation rolls back to external2
    pendingUpdate.reject(new Error('conflict'))
    await expect(updatePromise).resolves.toBe(false)
    expect(store.getSnapshot().config).toEqual(external2)

    stop()
  })

  it('preserves newer external broadcast when an in-flight mutation resolves stale afterwards', async () => {
    const pendingUpdate = createDeferred<AppConfig>()
    const initial: AppConfig = { ...DEFAULT_APP_CONFIG, theme: 'light', autoSave: false }
    const fake = createFakeConfigApi({
      get: vi.fn(async () => initial),
      update: vi.fn(() => pendingUpdate.promise)
    })
    const onError = vi.fn()
    const store = new ConfigStore({ configApi: fake.api, onError })
    const stop = store.start()
    await flushMicrotasks()

    const updatePromise = store.update({ theme: 'dark' })
    expect(store.getSnapshot().config.theme).toBe('dark')

    // Newer broadcast arrives before in-flight update settles
    const newerBroadcast: AppConfig = { ...initial, theme: 'light', autoSave: true }
    fake.emitChanged(newerBroadcast)
    expect(store.getSnapshot().config.theme).toBe('dark')

    // Stale in-flight update resolves afterwards -> must sync UI to newerBroadcast
    pendingUpdate.resolve({ ...initial, theme: 'dark', autoSave: false })
    await expect(updatePromise).resolves.toBe(true)
    expect(store.getSnapshot().config).toEqual(newerBroadcast)

    stop()
  })

  it('supports favorite and recent workspace domain operations with rollback on recent removal failure', async () => {
    const initial: AppConfig = {
      ...DEFAULT_APP_CONFIG,
      recentWorkspaces: ['/ws/a', '/ws/b'],
      favoriteWorkspaces: [{ path: '/ws/a', name: 'A', pinnedAt: '2026-01-01T00:00:00.000Z' }]
    }
    const afterToggle: AppConfig = {
      ...initial,
      favoriteWorkspaces: [
        ...initial.favoriteWorkspaces,
        { path: '/ws/b', name: 'B', pinnedAt: '2026-01-02T00:00:00.000Z' }
      ]
    }
    const afterRemoveFav: AppConfig = {
      ...afterToggle,
      favoriteWorkspaces: [afterToggle.favoriteWorkspaces[1]]
    }
    const removeRecentDeferred = createDeferred<AppConfig>()

    const fake = createFakeConfigApi({
      get: vi.fn(async () => initial),
      toggleFavoriteWorkspace: vi.fn(async () => afterToggle),
      removeFavoriteWorkspace: vi.fn(async () => afterRemoveFav),
      update: vi.fn(() => removeRecentDeferred.promise)
    })
    const onError = vi.fn()
    const store = new ConfigStore({ configApi: fake.api, onError })
    const stop = store.start()
    await flushMicrotasks()

    await expect(store.toggleFavoriteWorkspace('/ws/b', 'B')).resolves.toBe(true)
    expect(fake.api.toggleFavoriteWorkspace).toHaveBeenCalledWith('/ws/b', 'B')
    expect(store.getSnapshot().config.favoriteWorkspaces).toEqual(afterToggle.favoriteWorkspaces)

    await expect(store.removeFavoriteWorkspace('/ws/a')).resolves.toBe(true)
    expect(fake.api.removeFavoriteWorkspace).toHaveBeenCalledWith('/ws/a')
    expect(store.getSnapshot().config.favoriteWorkspaces).toEqual(afterRemoveFav.favoriteWorkspaces)

    const removeRecentPromise = store.removeRecentWorkspace('/ws/a')
    expect(fake.api.update).toHaveBeenCalledWith({ recentWorkspaces: ['/ws/b'] })
    expect(store.getSnapshot().config.recentWorkspaces).toEqual(['/ws/b'])

    removeRecentDeferred.reject(new Error('save failed'))
    await expect(removeRecentPromise).resolves.toBe(false)
    expect(store.getSnapshot().config.recentWorkspaces).toEqual(['/ws/a', '/ws/b'])
    expect(onError).toHaveBeenLastCalledWith('save failed', expect.any(Error))

    stop()
  })
})
