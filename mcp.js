// Lets any MCP client send a duck first: a preflight check of the APIs an agent is about to depend on, over stdio.
import { createInterface } from 'node:readline'
import { Agent } from './lib/agent.js'
import { CHECKS } from './lib/checks.js'
import { loadEnv } from './lib/env.js'
import { HOMES, JOBS } from './lib/jobs.js'
import { fileURLToPath } from 'node:url'
import { Produck } from './lib/produck.js'

// Settings come from the .env file next to this file, unless they are already set.
loadEnv(fileURLToPath(new URL('.env', import.meta.url)))

const TOOL = {
  name: 'ask_place',
  description: 'What to know about a place before going there: weather, a budget in local money, a short description, registered companies, research, open source. Each part is answered by a service found through Produck, and the reply names that service, every service that failed or was skipped, and every part left unanswered.',
  inputSchema: {
    type: 'object',
    properties: {
      place: { type: 'string', maxLength: 60, description: 'A city or place, for example Tokyo' },
      jobs: { type: 'array', minItems: 1, items: { enum: JOBS.map((job) => job.id) }, description: 'What to find out. If left out: weather, money and about' },
      amount: { type: 'number', minimum: 0.01, maximum: 999999999999, description: 'Budget to convert into the local currency. If left out: 1000' },
      currency: { enum: HOMES, description: 'Currency of the budget. If left out: INR' }
    },
    required: ['place'],
    additionalProperties: false
  }
}

const PREFLIGHT = {
  name: 'preflight',
  description: `Call this before your code depends on an API route. Produck lists the services that can do the job, each one is flown once with the same sample, and every live reply is held against the shape the catalog declares. The reply is a decision: which route to depend on, which to fall back to, and which to avoid, with the reason. Needs: ${CHECKS.map((check) => `${check.id} (${check.label.toLowerCase()})`).join(', ')}.`,
  inputSchema: {
    type: 'object',
    properties: {
      need: { enum: CHECKS.map((check) => check.id), description: 'What the agent will depend on. Give this, or route' },
      route: { type: 'string', description: 'One route of your own, as Produck names it, for example frankfurter:get:/rates. It is flown once with your request and compared with the catalog' },
      request: { type: 'object', description: 'The request for your route: query, body and path_params' },
      include_paid: { type: 'boolean', description: 'Also fly services that cost Produck credits. Works only when the server was started with ALLOW_PAID=1' }
    },
    additionalProperties: false
  }
}

let agent
const crew = () => (agent ??= new Agent({ produck: new Produck({ key: process.env.PRODUCK_API_KEY, base: process.env.PRODUCK_MCP_URL || undefined }) }))

async function preflight(wanted) {
  const { need, route, request, include_paid: paid, ...extra } = wanted && typeof wanted === 'object' && !Array.isArray(wanted) ? wanted : {}
  if (Object.keys(extra).length) return { text: `Unknown field: ${Object.keys(extra)[0].slice(0, 40)}. Use need, route, request, include_paid`, failed: true }
  if (paid !== undefined && typeof paid !== 'boolean') return { text: 'include_paid must be true or false', failed: true }
  const events = []
  if ((need === undefined) === (route === undefined)) return { text: 'Give need or route, one of them', failed: true }
  if (route !== undefined) await crew().probe({ route, request, paid: paid === true && process.env.ALLOW_PAID === '1' }, (event) => events.push(event))
  else await crew().check({ need, paid: paid === true && process.env.ALLOW_PAID === '1' }, (event) => events.push(event))
  const stopped = events.find((event) => event.type === 'stopped' || event.type === 'nobody')
  if (stopped) return { text: stopped.why, failed: true }
  const verdict = events.find((event) => event.type === 'verdict')
  const lines = events.filter((event) => event.type === 'checked').map((e) => `- ${e.name}${e.route ? ` (${e.route})` : ''} [${e.status}]: ${!e.flown ? `not flown, ${e.why}` : !e.ok ? `failed, ${e.why}` : `answered in ${e.ms} ms; catalog ${e.shape.verdict === 'undeclared' ? 'declares no reply shape' : `${e.shape.verdict}, ${e.shape.present} of ${e.shape.declared} declared fields`}${e.shape.missing.length ? `; declared but absent: ${e.shape.missing.join(', ')}` : ''}${e.shape.verdict === 'drift' && e.shape.extra.length ? `; sent instead: ${e.shape.extra.join(', ')}` : ''}${e.answer ? `; answer: ${e.answer}` : e.answer === false ? '; no usable answer in the reply' : ''}`}`)
  const order = verdict.plan.map((step, index) => `${index + 1}. ${step.route}${step.readLive ? ' (read by its live field names, not the catalog ones)' : ''}`)
  const avoid = verdict.avoid.map((each) => `Avoid ${each.name}: ${each.why}.`)
  return { text: [`${verdict.label}, sample: ${events.find((event) => event.type === 'look').sample}`, verdict.line, ...(order.length ? ['Order to use:', ...order] : []), ...(verdict.why.length ? ['Why:', ...verdict.why.map((each) => `- ${each}`)] : []), ...avoid, ...(verdict.caveat ? [verdict.caveat] : []), 'What each service did:', ...lines].join('\n'), failed: !events.some((event) => event.type === 'checked' && ['verified', 'partial match', 'unverified', 'schema mismatch'].includes(event.status)) }
}

async function askPlace(wanted) {
  crew()
  const events = []
  const { place, jobs, amount, currency, ...extra } = wanted && typeof wanted === 'object' && !Array.isArray(wanted) ? wanted : {}
  if (Object.keys(extra).length) return { text: `Unknown field: ${Object.keys(extra)[0].slice(0, 40)}. Use place, jobs, amount, currency`, failed: true }
  if (jobs !== undefined && !Array.isArray(jobs)) return { text: 'jobs must be a list', failed: true }
  await agent.ask({ place, jobs, amount, currency }, (event) => events.push(event))
  const stopped = events.find((event) => event.type === 'stopped')
  if (stopped) return { text: stopped.why, failed: true }
  // One line per part, with the services that failed or were skipped for that part on the same line.
  const names = new Map()
  const before = {}
  const lines = events.flatMap((event) => {
    if (event.type === 'found') for (const service of event.services) names.set(service.id, service.name)
    if (event.type === 'fail' || event.type === 'skip') ((before[event.job] ??= { fail: [], skip: [] })[event.type]).push(`${names.get(event.service) ?? event.service} (${event.why})`)
    const { fail = [], skip = [] } = before[event.job] ?? {}
    const told = `${fail.length ? ` Failed: ${fail.join('; ')}.` : ''}${skip.length ? ` Skipped: ${skip.join('; ')}.` : ''}`
    if (event.type === 'answer') return [{ job: event.job, text: `${event.label}: ${event.text}${event.note ? ` (${event.note})` : ''} [answered by ${event.name} in ${event.ms} ms]${told ? ` Before that:${told}` : ''}` }]
    if (event.type === 'nobody') return [{ job: event.job, text: `${event.calm ? event.label : `Unanswered (${event.label})`}: ${event.why}.${told}` }]
    return []
  })
  const useful = events.some((event) => (event.type === 'answer' && event.job !== 'place') || event.calm)
  // Parts come back in the order they finished; the reply keeps one fixed order.
  const order = ['place', ...JOBS.map((job) => job.id)]
  return { text: lines.sort((a, b) => order.indexOf(a.job) - order.indexOf(b.job)).map((line) => line.text).join('\n'), failed: !useful }
}

const SPEAKS = ['2025-03-26', '2024-11-05', '2025-06-18']

async function handle({ id, method, params }) {
  if (method === 'initialize') return { protocolVersion: SPEAKS.includes(params?.protocolVersion) ? params.protocolVersion : SPEAKS[0], capabilities: { tools: {} }, serverInfo: { name: 'ducksellite', version: '0.1.0' } }
  if (method === 'tools/list') return { tools: [PREFLIGHT, TOOL] }
  if (method === 'ping') return {}
  if (method === 'tools/call') {
    if (params?.name !== TOOL.name && params?.name !== PREFLIGHT.name) throw Object.assign(new Error(`Unknown tool: ${params?.name}`), { code: -32602 })
    const made = await (params.name === PREFLIGHT.name ? preflight : askPlace)(params.arguments).catch((error) => ({ text: `Ducksellite could not run. ${error.message}`, failed: true }))
    return { content: [{ type: 'text', text: made.text }], isError: made.failed }
  }
  if (id === undefined) return undefined
  throw Object.assign(new Error(`Unknown method: ${method}`), { code: -32601 })
}

async function answer(message) {
  if (!message || typeof message !== 'object' || typeof message.method !== 'string') return send({ id: message?.id ?? null, error: { code: -32600, message: 'Not a JSON-RPC request' } })
  // A call that wants no reply is not run: nobody would read what it spent.
  if (message.id === undefined && message.method === 'tools/call') return
  try {
    const result = await handle(message)
    if (message.id !== undefined && result !== undefined) send({ id: message.id, result })
  } catch (error) {
    if (message.id !== undefined) send({ id: message.id, error: { code: error.code ?? -32603, message: error.message } })
  }
}

// The reader may leave at any moment; that is not a crash.
process.stdout.on('error', () => process.exit(0))
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return send({ id: null, error: { code: -32700, message: 'Send one JSON-RPC message per line' } })
  }
  if (Array.isArray(message) && !message.length) return answer(null)
  for (const one of Array.isArray(message) ? message : [message]) await answer(one)
})
