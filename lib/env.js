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
  const text = raw[0] === 0xff && raw[1] === 0xfe ? raw.toString('utf16le') : raw.toString('utf8')
  for (const [name, value] of Object.entries(parseEnv(text.replace(/^\ufeff/, '')))) if (!into[name]) into[name] = value
}
