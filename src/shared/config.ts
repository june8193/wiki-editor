export interface FavoriteWorkspace {
  path: string
  name: string
  pinnedAt: string // ISO-8601
}

export type ThemeMode = 'light' | 'dark'

export const DEFAULT_GIT_AUTO_FETCH_INTERVAL_MS = 180_000
export const MIN_GIT_AUTO_FETCH_INTERVAL_MS = 30_000

export interface AppConfig {
  version: 1
  theme: ThemeMode
  autoSave: boolean
  autoSaveDelayMs: number
  showHeadingNumbers: boolean
  defaultTerminalProfile: string | null
  gitAutoFetch: boolean
  gitAutoFetchIntervalMs: number
  autoCheckUpdates: boolean
  favoriteWorkspaces: FavoriteWorkspace[]
  recentWorkspaces: string[]
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  version: 1,
  theme: 'light',
  autoSave: false,
  autoSaveDelayMs: 1000,
  showHeadingNumbers: true,
  defaultTerminalProfile: null,
  gitAutoFetch: true,
  gitAutoFetchIntervalMs: DEFAULT_GIT_AUTO_FETCH_INTERVAL_MS,
  autoCheckUpdates: true,
  favoriteWorkspaces: [],
  recentWorkspaces: []
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function shallowClone<T extends object>(item: T): T {
  return { ...item }
}

function isFavoriteWorkspace(value: unknown): value is FavoriteWorkspace {
  return (
    isPlainRecord(value) &&
    typeof value.path === 'string' &&
    value.path.trim().length > 0 &&
    typeof value.name === 'string' &&
    value.name.trim().length > 0 &&
    typeof value.pinnedAt === 'string'
  )
}

const PARSE_FAILED = Symbol('PARSE_FAILED')

function parseTypedArray<T>(
  value: unknown,
  guard: (item: unknown) => item is T,
  cloneItem: (item: T) => T,
  strict: boolean
): T[] | typeof PARSE_FAILED {
  if (!Array.isArray(value)) return PARSE_FAILED
  if (strict && !value.every(guard)) return PARSE_FAILED
  return value.filter(guard).map(cloneItem)
}

interface FieldSpec<K extends keyof AppConfig> {
  parse: (value: unknown, strict: boolean) => AppConfig[K] | typeof PARSE_FAILED
  errorMessage: string
}

const CONFIG_FIELD_SPECS: { [K in keyof AppConfig]: FieldSpec<K> } = {
  version: {
    parse: (value) => (value === 1 ? 1 : PARSE_FAILED),
    errorMessage: 'Invalid config version: expected 1'
  },
  theme: {
    parse: (value) => (value === 'light' || value === 'dark' ? value : PARSE_FAILED),
    errorMessage: 'Invalid theme: expected "light" or "dark"'
  },
  autoSave: {
    parse: (value) => (typeof value === 'boolean' ? value : PARSE_FAILED),
    errorMessage: 'Invalid autoSave: expected boolean'
  },
  autoSaveDelayMs: {
    parse: (value) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return PARSE_FAILED
      const rounded = Math.round(value)
      return rounded > 0 ? rounded : PARSE_FAILED
    },
    errorMessage: 'Invalid autoSaveDelayMs: expected positive finite number'
  },
  showHeadingNumbers: {
    parse: (value) => (typeof value === 'boolean' ? value : PARSE_FAILED),
    errorMessage: 'Invalid showHeadingNumbers: expected boolean'
  },
  defaultTerminalProfile: {
    parse: (value) => {
      if (value === null) return null
      if (typeof value !== 'string') return PARSE_FAILED
      const trimmed = value.trim()
      return trimmed.length > 0 ? trimmed : PARSE_FAILED
    },
    errorMessage: 'Invalid defaultTerminalProfile: expected non-empty string or null'
  },
  gitAutoFetch: {
    parse: (value) => (typeof value === 'boolean' ? value : PARSE_FAILED),
    errorMessage: 'Invalid gitAutoFetch: expected boolean'
  },
  gitAutoFetchIntervalMs: {
    parse: (value) => {
      if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
        return PARSE_FAILED
      }
      return value >= MIN_GIT_AUTO_FETCH_INTERVAL_MS ? value : PARSE_FAILED
    },
    errorMessage: `Invalid gitAutoFetchIntervalMs: expected finite integer >= ${MIN_GIT_AUTO_FETCH_INTERVAL_MS}`
  },
  autoCheckUpdates: {
    parse: (value) => (typeof value === 'boolean' ? value : PARSE_FAILED),
    errorMessage: 'Invalid autoCheckUpdates: expected boolean'
  },
  favoriteWorkspaces: {
    parse: (value, strict) => parseTypedArray(value, isFavoriteWorkspace, shallowClone, strict),
    errorMessage: 'Invalid favoriteWorkspaces: expected FavoriteWorkspace[]'
  },
  recentWorkspaces: {
    parse: (value, strict) =>
      parseTypedArray(
        value,
        (item): item is string => typeof item === 'string',
        (item) => item,
        strict
      ),
    errorMessage: 'Invalid recentWorkspaces: expected string[]'
  }
}

const CONFIG_KEYS = Object.keys(CONFIG_FIELD_SPECS) as Array<keyof AppConfig>

export function cloneAppConfig(config: AppConfig): AppConfig {
  return {
    ...config,
    favoriteWorkspaces: config.favoriteWorkspaces.map(shallowClone),
    recentWorkspaces: [...config.recentWorkspaces]
  }
}

export function normalizeAppConfig(
  raw: Record<string, unknown>,
  base: AppConfig = DEFAULT_APP_CONFIG
): AppConfig {
  const result = cloneAppConfig(base)
  for (const key of CONFIG_KEYS) {
    const parsed = CONFIG_FIELD_SPECS[key].parse(raw[key], false)
    if (parsed !== PARSE_FAILED) {
      ;(result as Record<keyof AppConfig, unknown>)[key] = parsed
    }
  }
  result.version = 1
  return result
}

/**
 * Strictly validates a partial config update payload, throwing on invalid fields or types.
 */
export function validateConfigPatch(raw: unknown): Partial<AppConfig> {
  if (!isPlainRecord(raw)) {
    throw new Error('Config update payload must be a plain object')
  }

  const patch: Partial<AppConfig> = {}
  for (const key of CONFIG_KEYS) {
    if (key in raw && raw[key] !== undefined) {
      const spec = CONFIG_FIELD_SPECS[key]
      const parsed = spec.parse(raw[key], true)
      if (parsed === PARSE_FAILED) {
        throw new Error(spec.errorMessage)
      }
      ;(patch as Record<keyof AppConfig, unknown>)[key] = parsed
    }
  }
  return patch
}

const CONFIG_KEY_SET = new Set<string>(CONFIG_KEYS)

/**
 * Parses and strictly validates raw config.json text against the AppConfig schema.
 */
export function validateConfigRaw(rawText: string): AppConfig {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`Invalid JSON syntax in config.json: ${reason}`)
  }

  if (!isPlainRecord(parsed)) {
    throw new Error('Config document must be a plain object')
  }

  for (const key of Object.keys(parsed)) {
    if (!CONFIG_KEY_SET.has(key)) {
      throw new Error(`Unknown config key: "${key}"`)
    }
  }

  const validatedPatch = validateConfigPatch(parsed)
  return normalizeAppConfig(validatedPatch, DEFAULT_APP_CONFIG)
}
