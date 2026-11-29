import { type TextEncoding, UnencodableCharactersError } from '@shared/encoding'
import {
  decodeTextAuto,
  decodeTextWithEncoding,
  encodeTextWithEncoding as encodeTextBytesWithEncoding,
  findUnencodableCharacters,
  isStrictUtf8
} from '@shared/textEncodingCodec'

export {
  decodeTextAuto,
  decodeTextWithEncoding,
  findUnencodableCharacters,
  UnencodableCharactersError
}

/**
 * Encodes `text` into `encoding` as a Node `Buffer`, throwing `UnencodableCharactersError` when
 * characters cannot be represented unless `allowLossy` is explicitly `true`.
 */
export function encodeTextWithEncoding(
  text: string,
  encoding: TextEncoding,
  options: { allowLossy?: boolean } = {}
): Buffer {
  const bytes = encodeTextBytesWithEncoding(text, encoding, options)
  return Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

function getUtf8SequenceLength(leadByte: number): number {
  if ((leadByte & 0x80) === 0) return 1
  if ((leadByte & 0xe0) === 0xc0) return 2
  if ((leadByte & 0xf0) === 0xe0) return 3
  if ((leadByte & 0xf8) === 0xf0) return 4
  return 1
}

function findUtf8BoundaryEnd(buffer: Buffer, maxBytes: number): number {
  let leadIndex = maxBytes - 1
  let steps = 0
  while (leadIndex > 0 && (buffer[leadIndex] & 0xc0) === 0x80 && steps < 3) {
    leadIndex -= 1
    steps += 1
  }
  const seqLen = getUtf8SequenceLength(buffer[leadIndex])
  return leadIndex + seqLen > maxBytes ? leadIndex : maxBytes
}

function findCp949BoundaryEnd(buffer: Buffer, maxBytes: number): number {
  const lastNewline = buffer.lastIndexOf(0x0a, maxBytes - 1)
  let index = lastNewline >= 0 ? lastNewline + 1 : 0

  while (index < maxBytes) {
    const byte = buffer[index]
    const charLen = byte >= 0x81 && byte <= 0xfe && index + 1 < buffer.length ? 2 : 1
    if (index + charLen > maxBytes) {
      return index
    }
    index += charLen
  }

  return maxBytes
}

/**
 * Truncates `buffer` to at most `maxBytes` without splitting a multibyte UTF-8 or CP949 character.
 */
export function truncateBufferAtCharBoundary(
  buffer: Buffer,
  maxBytes: number,
  encoding: TextEncoding | 'auto' = 'auto'
): Buffer {
  if (maxBytes <= 0) {
    return buffer.subarray(0, 0)
  }
  if (buffer.byteLength <= maxBytes) {
    return buffer
  }

  if (encoding === 'auto') {
    const utf8End = findUtf8BoundaryEnd(buffer, maxBytes)
    if (isStrictUtf8(buffer.subarray(0, utf8End))) {
      return buffer.subarray(0, utf8End)
    }
    return buffer.subarray(0, findCp949BoundaryEnd(buffer, maxBytes))
  }

  const safeEnd =
    encoding === 'utf-8'
      ? findUtf8BoundaryEnd(buffer, maxBytes)
      : findCp949BoundaryEnd(buffer, maxBytes)

  return buffer.subarray(0, safeEnd)
}
