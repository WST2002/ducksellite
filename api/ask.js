import { Agent } from '../lib/agent.js'
import { Produck } from '../lib/produck.js'

const PER_MINUTE = 8
const EVERYONE_PER_MINUTE = Number(process.env.ASKS_PER_MINUTE ?? 60)
const hits = new Map()
let everyone = []
let agent

function allowed(who, now = Date.now()) {
  const recent = (hits.get(who) ?? []).filter((at) => now - at < 60000)
  everyone = everyone.filter((at) => now - at < 60000)
  // The shared cap holds even when a caller invents a new address for every request.
  if (recent.length >= PER_MINUTE || everyone.length >= EVERYONE_PER_MINUTE) return false
  everyone.push(now)
  hits.set(who, [...recent, now])
  if (hits.size > 5000) hits.clear()
  return true
}

async function bodyOf(request) {
  let raw = ''
  for await (const chunk of request) {
    raw += chunk
    if (raw.length > 2000) throw new Error('too long')
  }
  const parsed = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object') throw new Error('not an object')
  return { question: String(parsed.question ?? ''), place: String(parsed.place ?? ''), grounded: parsed.grounded }
}

export default async function ask(request, response) {
  const refuse = (status, why) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: why }))
  if (request.method !== 'POST') return refuse(405, 'Use POST')
  const who = String(request.headers['x-forwarded-for'] ?? request.socket.remoteAddress).split(',')[0]
  if (!allowed(who)) return refuse(429, 'Too many questions, try again in a minute')
  let input
  try {
    input = await bodyOf(request)
  } catch {
    return refuse(400, 'Send JSON like {"question":"weather in Tokyo"}')
  }
  agent ??= new Agent({ produck: new Produck({ key: process.env.PRODUCK_API_KEY, base: process.env.PRODUCK_MCP_URL || undefined }) })
  response.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
  await agent.ask(input, (event) => response.write(`${JSON.stringify(event)}\n`))
  response.end()
}
