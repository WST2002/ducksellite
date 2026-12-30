#!/usr/bin/env node
// Lets any MCP client ask Ducksellite about a place over stdio.
import { createInterface } from 'node:readline'
import { Agent } from './lib/agent.js'
import { Produck } from './lib/produck.js'

const TOOL = {
  name: 'ask_place',
  description: 'Ask about any place on Earth: weather, money, about, companies, research, open source. Each part is answered by the best service found through Produck, and the reply names that service. Parts no service could answer are listed as unanswered.',
  inputSchema: { type: 'object', properties: { question: { type: 'string', maxLength: 200, description: 'For example: What is 50,000 worth in Tokyo, and will it rain?' } }, required: ['question'], additionalProperties: false }
}

let agent
async function askPlace(question) {
  agent ??= new Agent({ produck: new Produck({ key: process.env.PRODUCK_API_KEY, base: process.env.PRODUCK_MCP_URL || undefined }) })
  const events = []
  await agent.ask({ question: String(question ?? '') }, (event) => events.push(event))
  const stopped = events.find((event) => event.type === 'stopped')
  if (stopped) return { text: stopped.why, failed: true }
  const lines = events.flatMap((event) => {
    if (event.type === 'answer') return [`${event.label}: ${event.text}${event.note ? ` (${event.note})` : ''} [${event.name}, ${event.ms} ms]`]
    if (event.type === 'fail' || event.type === 'skip') return [`${event.type === 'fail' ? 'Tried' : 'Skipped'} ${event.service}: ${event.why}`]
    if (event.type === 'nobody') return [`Unanswered (${event.job}): ${event.why}`]
    return []
  })
  return { text: lines.join('\n'), failed: !events.some((event) => event.type === 'answer' && event.job !== 'place') }
}

async function handle({ id, method, params }) {
  if (method === 'initialize') return { protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'ducksellite', version: '0.1.0' } }
  if (method === 'tools/list') return { tools: [TOOL] }
  if (method === 'ping') return {}
  if (method === 'tools/call') {
    if (params?.name !== TOOL.name) throw Object.assign(new Error(`Unknown tool: ${params?.name}`), { code: -32602 })
    const made = await askPlace(params.arguments?.question).catch((error) => ({ text: `Ducksellite could not run: ${error.message}`, failed: true }))
    return { content: [{ type: 'text', text: made.text }], isError: made.failed }
  }
  if (id === undefined) return undefined
  throw Object.assign(new Error(`Unknown method: ${method}`), { code: -32601 })
}

async function answer(message) {
  if (!message || typeof message !== 'object' || typeof message.method !== 'string') return send({ id: message?.id ?? null, error: { code: -32600, message: 'Not a JSON-RPC request' } })
  try {
    const result = await handle(message)
    if (message.id !== undefined && result !== undefined) send({ id: message.id, result })
  } catch (error) {
    if (message.id !== undefined) send({ id: message.id, error: { code: error.code ?? -32603, message: error.message } })
  }
}

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return send({ id: null, error: { code: -32700, message: 'Send one JSON-RPC message per line' } })
  }
  for (const one of Array.isArray(message) ? message : [message]) await answer(one)
})
