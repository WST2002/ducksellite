import { Agent, problemWith, replay } from '../lib/agent.js'
import { Limiter } from '../lib/limit.js'
import { Produck } from '../lib/produck.js'
import { checkOf } from '../lib/checks.js'

let limiter
let agent

// A forwarded address counts only behind a proxy that sets it; a direct caller could write anything there.
function caller(request) {
  // The proxy appends the address it saw, so only the last entry is its own word.
  const forwarded = process.env.VERCEL ? request.headers['x-real-ip'] : process.env.TRUST_PROXY === '1' ? String(request.headers['x-forwarded-for'] ?? '').split(',').at(-1) : null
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
  return { place: parsed.place, jobs: parsed.jobs, amount: parsed.amount, currency: parsed.currency, grounded: parsed.grounded, need: parsed.need, paid: parsed.paid, route: parsed.route, request: parsed.request, recorded: parsed.recorded }
}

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

// Starts the searches for every job, so the first question does not wait for them one after another.
export function warm() {
  try {
    agent ??= new Agent({ produck: new Produck({ key: process.env.PRODUCK_API_KEY, base: process.env.PRODUCK_MCP_URL || undefined }) })
    agent.warm()
  } catch {}
}
if (process.env.VERCEL) warm()

export default async function ask(request, response) {
  const refuse = (status, why, more = {}) => response.writeHead(status, { 'content-type': 'application/json', ...more }).end(JSON.stringify({ error: why }))
  if (request.method !== 'POST') return refuse(405, 'Use POST', { allow: 'POST' })
  if (foreign(request)) return refuse(403, 'Ask from the Ducksellite page itself')
  if (!String(request.headers['content-type']).toLowerCase().startsWith('application/json')) return refuse(415, 'Send the question as application/json')
  let input
  try {
    input = await bodyOf(request)
  } catch {
    return refuse(400, 'That request could not be read. Send JSON such as {"need":"rate"}')
  }
  // A question the agent will refuse anyway reaches no service, so it is not counted. The caps are read here,
  // after the settings file has been loaded.
  limiter ??= new Limiter({ perMinute: process.env.ASKS_PER_MINUTE, perDay: process.env.ASKS_PER_DAY })
  const probing = input.route !== undefined
  const checking = probing || input.need !== undefined
  const problem = probing ? null : checking ? (checkOf(input.need) ? null : 'Choose what to check') : problemWith(input)
  if (problem) return refuse(400, problem)
  const full = limiter.refusal(caller(request))
  if (full) return refuse(429, full)
  try {
    agent ??= new Agent({ produck: new Produck({ key: process.env.PRODUCK_API_KEY, base: process.env.PRODUCK_MCP_URL || undefined }) })
  } catch {
    return refuse(500, 'This server has no PRODUCK_API_KEY yet')
  }
  let open = true
  response.on('close', () => (open = false))
  response.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
  // Services that cost credits are flown only when the server allows it and the visitor asked for it.
  const send = (event) => open && response.write(`${JSON.stringify(event)}\n`)
  if (input.recorded === true && !probing) replay(input.need, send)
  else if (probing) await agent.probe({ route: input.route, request: input.request, paid: input.paid === true && process.env.ALLOW_PAID === '1' }, send, { alive: () => open })
  else if (checking) await agent.check({ need: input.need, paid: input.paid === true && process.env.ALLOW_PAID === '1' }, send, { alive: () => open })
  else await agent.ask(input, send, { alive: () => open })
  response.end()
}
