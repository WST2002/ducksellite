import { Agent } from '../lib/agent.js'
import { placesIn } from '../lib/jobs.js'
import { Produck } from '../lib/produck.js'

const PER_MINUTE = 8
const EVERYONE_PER_MINUTE = Number(process.env.ASKS_PER_MINUTE ?? 60)
const hits = new Map()
let everyone = []
let agent

// Counts only questions that will reach Produck. The shared cap holds even when a caller keeps changing address.
function allowed(who, now = Date.now()) {
  const recent = (hits.get(who) ?? []).filter((at) => now - at < 60000)
  everyone = everyone.filter((at) => now - at < 60000)
  if (recent.length >= PER_MINUTE || everyone.length >= EVERYONE_PER_MINUTE) return false
  everyone.push(now)
  hits.set(who, [...recent, now])
  if (hits.size > 5000) hits.clear()
  return true
}

// A forwarded address counts only behind a proxy that sets it; a direct caller could write anything there.
function caller(request) {
  const forwarded = process.env.VERCEL || process.env.TRUST_PROXY ? request.headers['x-forwarded-for'] : null
  return String(forwarded ?? request.socket.remoteAddress).split(',')[0].trim()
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
  return { question: parsed.question, place: parsed.place, grounded: parsed.grounded }
}

const reaches = ({ question, place }) => (typeof place === 'string' && place.trim()) || (typeof question === 'string' && placesIn(question).length)

export default async function ask(request, response) {
  const refuse = (status, why) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: why }))
  if (request.method !== 'POST') return refuse(405, 'Use POST')
  let input
  try {
    input = await bodyOf(request)
  } catch {
    return refuse(400, 'Send JSON like {"question":"weather in Tokyo"}')
  }
  if (reaches(input) && !allowed(caller(request))) return refuse(429, 'Too many questions, try again in a minute')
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
