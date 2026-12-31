// Compares a live reply with the shape Produck's catalog declares for the route. One check for every service:
// nothing here knows any service by name.
const kind = (value) => (value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value)
const fits = (declared, got) => declared === got || (declared === 'number' && got === 'integer') || got === 'null'
const DEEPEST = 3
const MOST = 60

function walk(shape, value, at, depth, found) {
  if (!shape || typeof shape !== 'object' || depth > DEEPEST) return
  const got = kind(value)
  if (typeof shape.type === 'string' && !fits(shape.type, got)) return found.wrong.push(`${at || 'reply'}: declared ${shape.type}, got ${got}`)
  if (got === 'array' && shape.items && value.length) return walk(shape.items, value[0], `${at}[]`, depth + 1, found)
  if (got !== 'object' || !shape.properties || typeof shape.properties !== 'object') return
  const names = Object.keys(shape.properties).slice(0, MOST)
  for (const name of names) {
    found.declared += 1
    if (Object.hasOwn(value, name)) {
      found.present += 1
      walk(shape.properties[name], value[name], `${at}.${name}`, depth + 1, found)
    } else found.missing.push(`${at}.${name}`.replace(/^\./, ''))
  }
  if (depth === 0) found.extra = Object.keys(value).filter((key) => !names.includes(key)).slice(0, MOST)
}

// match: every declared field is there with the declared type. partly: some declared fields are absent (often optional ones).
// drift: a declared type is wrong, or fewer than half of the declared fields are there. undeclared: the catalog gives no shape.
export function compare(shape, value) {
  const found = { declared: 0, present: 0, missing: [], wrong: [], extra: [] }
  const described = shape && typeof shape === 'object' && (shape.properties || shape.items)
  if (described) walk(shape, value, '', 0, found)
  const verdict = !described ? 'undeclared' : found.wrong.length || (found.declared > 0 && found.present / found.declared < 0.5) ? 'drift' : found.missing.length ? 'partly' : 'match'
  return { verdict, declared: found.declared, present: found.present, missing: found.missing.slice(0, 8), wrong: found.wrong.slice(0, 4), extra: found.extra.slice(0, 8) }
}
