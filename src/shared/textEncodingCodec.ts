import iconv from 'iconv-lite'
import {
  type ReadFileWithEncodingResult,
  type TextEncoding,
  type UnencodableCharsInfo,
  UnencodableCharactersError
} from './encoding'

const STRICT_UTF8_DECODER = new TextDecoder('utf-8', { fatal: true })
const LOSSY_UTF8_DECODER = new TextDecoder('utf-8', { fatal: false })
const UTF8_ENCODER = new TextEncoder()

const DEFAULT_UNENCODABLE_SAMPLE_LIMIT = 5

/**
 * Returns true if `bytes` is valid strict UTF-8.
 */
export function isStrictUtf8(bytes: Uint8Array): boolean {
  try {
    STRICT_UTF8_DECODER.decode(bytes)
    return true
  } catch {
    return false
  }
}

/**
 * Decodes raw bytes by trying strict UTF-8 validation first and falling back to CP949 (`euc-kr`).
 */
export function decodeTextAuto(bytes: Uint8Array): ReadFileWithEncodingResult {
  if (bytes.byteLength === 0) {
    return { content: '', encoding: 'utf-8' }
  }
  try {
    return {
      content: STRICT_UTF8_DECODER.decode(bytes),
      encoding: 'utf-8'
    }
  } catch {
    return {
      content: iconv.decode(bytes as Parameters<typeof iconv.decode>[0], 'cp949'),
      encoding: 'euc-kr'
    }
  }
}

/**
 * Decodes raw bytes using an explicitly requested text encoding.
 */
export function decodeTextWithEncoding(bytes: Uint8Array, encoding: TextEncoding): string {
  if (encoding === 'euc-kr') {
    return iconv.decode(bytes as Parameters<typeof iconv.decode>[0], 'cp949')
  }
  return LOSSY_UTF8_DECODER.decode(bytes)
}

/**
 * Inspects `text` for characters that cannot be represented in `encoding` (CP949 for `euc-kr`),
 * distinguishing literal `?` from replacement characters.
 */
export function findUnencodableCharacters(
  text: string,
  encoding: TextEncoding,
  maxSamples = DEFAULT_UNENCODABLE_SAMPLE_LIMIT
): UnencodableCharsInfo {
  if (encoding === 'utf-8' || text.length === 0) {
    return { count: 0, samples: [] }
  }

  const encoded = iconv.encode(text, 'cp949')
  if (iconv.decode(encoded, 'cp949') === text) {
    return { count: 0, samples: [] }
  }

  let count = 0
  const samples: string[] = []
  const seenSamples = new Set<string>()
  const encodableCache = new Map<string, boolean>()

  for (const ch of text) {
    let encodable = encodableCache.get(ch)
    if (encodable === undefined) {
      if (ch === '?') {
        encodable = true
      } else {
        const roundTripped = iconv.decode(iconv.encode(ch, 'cp949'), 'cp949')
        encodable = roundTripped === ch
      }
      encodableCache.set(ch, encodable)
    }

    if (!encodable) {
      count += 1
      if (samples.length < maxSamples && !seenSamples.has(ch)) {
        seenSamples.add(ch)
        samples.push(ch)
      }
    }
  }

  return { count, samples }
}

/**
 * Encodes `text` into `encoding`, throwing `UnencodableCharactersError` when characters cannot be
 * represented unless `allowLossy` is explicitly `true`.
 */
export function encodeTextWithEncoding(
  text: string,
  encoding: TextEncoding,
  options: { allowLossy?: boolean } = {}
): Uint8Array {
  if (encoding === 'utf-8') {
    return UTF8_ENCODER.encode(text)
  }

  const unencodable = findUnencodableCharacters(text, 'euc-kr')
  if (unencodable.count > 0 && !options.allowLossy) {
    throw new UnencodableCharactersError('euc-kr', unencodable)
  }

  return iconv.encode(text, 'cp949')
}
