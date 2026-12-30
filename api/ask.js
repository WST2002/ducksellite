import { Agent, problemWith } from '../lib/agent.js'
import { Produck } from '../lib/produck.js'

const PER_MINUTE = 12
const EVERYONE_PER_DAY = Number(process.env.ASKS_PER_DAY ?? 3000)
const EVERYONE_PER_MINUTE = Number(process.env.ASKS_PER_MINUTE ?? 60)
const hits = new Map()
let everyone = []
let today = { day: '', asked: 0 }
let agent

// Counts only questions that will reach Produck. The shared caps hold even when a caller keeps changing address.
function allowed(who, now = Date.now()) {
  const recent = (hits.get(who) ?? []).filter((at) => now - at < 60000)
  everyone = everyone.filter((at) => now - at < 60000)
  const day = new Date(now).toISOString().slice(0, 10)
  if (today.day !== day) today = { day, asked: 0 }
  if (recent.length >= PER_MINUTE || everyone.length >= EVERYONE_PER_MINUTE || today.asked >= EVERYONE_PER_DAY) return false
  today.asked += 1
  everyone.push(now)
  hits.set(who, [...recent, now])
  if (hits.size > 5000) hits.clear()
  return true
}

// A forwarded address counts only behind a proxy that sets it; a direct caller could write anything there.
function caller(request) {
  // The proxy appends the address it saw, so only the last entry is its own word.
  const forwarded = process.env.VERCEL ? request.headers['x-real-ip'] : process.env.TRUST_PROXY ? String(request.headers['x-forwarded-for'] ?? '').split(',').at(-1) : null
  return String(forwarded ?? '').trim() || String(request.socket.remoteAddress)
}

async function bodyOf(request) {
  request.setEncoding('utf8')
  let raw = ''
  for await (const chunk of request) {
    raw += chunk
    if (raw.length > 2000) throw new Error('too long')
  }
  const parsed = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object') throw new Error('not an object')
  return { place: parsed.place, jobs: parsed.jobs, amount: parsed.amount, currency: parsed.currency, grounded: parsed.grounded }
}

// The same reading of the place as the agent's, so what is not counted here is never flown there.
// Only this page may ask. JSON as the content type makes a browser check first before another site can send.
function foreign(request) {
  const origin = request.headers.origin
  if (!origin) return false
  try {
    return new URL(origin).host !== request.headers.host
  } catch {
    return true
  }
}

export default async function ask(request, response) {
  const refuse = (status, why, more = {}) => response.writeHead(status, { 'content-type': 'application/json', ...more }).end(JSON.stringify({ error: why }))
  if (request.method !== 'POST') return refuse(405, 'Use POST', { allow: 'POST' })
  if (foreign(request)) return refuse(403, 'Ask from the Ducksellite page itself')
  if (!String(request.headers['content-type']).toLowerCase().startsWith('application/json')) return refuse(415, 'Send the question as application/json')
  let input
  try {
    input = await bodyOf(request)
  } catch {
    return refuse(400, 'Send JSON like {"place":"Tokyo","jobs":["weather"]}')
  }
  if (!problemWith(input) && !allowed(caller(request))) return refuse(429, 'Too many questions, try again in a minute')
  try {
    agent ??= new Agent({ produck: new Produck({ key: process.env.PRODUCK_API_KEY, base: process.env.PRODUCK_MCP_URL || undefined }) })
  } catch {
    return refuse(500, 'This server has no PRODUCK_API_KEY yet')
  }
  let open = true
  response.on('close', () => (open = false))
  response.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
  await agent.ask(input, (event) => open && response.write(`${JSON.stringify(event)}\n`), { alive: () => open })
  response.end()
}
