import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

// Reads a .env file into the settings that are not set yet. Windows tools often save it as UTF-16
// or with a mark in front of the first name; both are read like a plain file.
export function loadEnv(file, into = process.env) {
  let raw
  try {
    raw = readFileSync(file)
  } catch {
    return
  }
  // Two bytes per letter show as a zero byte beside every plain letter; which side tells the byte order.
  const head = raw.subarray(0, 64)
  const wide = head.filter((byte) => byte === 0).length * 3 >= head.length && head.length > 1
  const swapped = wide && (raw[0] === 0xfe || raw[0] === 0)
  const text = wide ? (swapped ? Buffer.from(raw.subarray(0, raw.length - (raw.length % 2))).swap16() : raw).toString('utf16le') : raw.toString('utf8')
  for (const [name, value] of Object.entries(parseEnv(text.replace(/^\ufeff/, '').replaceAll('\0', '')))) if (!into[name]) into[name] = value
}
