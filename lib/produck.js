const MCP = 'https://agentic.tryproduck.com/mcp'

// Runs inside Produck's search tool: who could do this job, best first, and what each one offers.
const DISCOVER = `async () => {
  const goal = __GOAL__
  const ranked = (await produck.search(goal, { limit: 5 })).providers ?? []
  return Promise.all(ranked.map(async (service) => {
    const found = await produck.search(goal, { provider: service.id, limit: 8 }).catch(() => null)
    return { id: service.id, name: service.name, routes: (found?.candidates ?? []).map((c) => ({ id: c.routeId, access: c.auth_status })) }
  }))
}`

// Talks to the Produck MCP router through its two tools: search and execute.
export class Produck {
  constructor({ key, base = MCP, timeoutMs = 12000 }) {
    if (!key) throw new Error('PRODUCK_API_KEY is missing: create one at https://agentic.tryproduck.com/quickstart')
    Object.assign(this, { key, base, timeoutMs, requests: 0 })
  }

  async tool(name, code, timeoutMs = this.timeoutMs) {
    this.requests += 1
    const response = await fetch(this.base, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: this.requests, method: 'tools/call', params: { name, arguments: { code } } }),
      signal: AbortSignal.timeout(timeoutMs)
    })
    const text = await response.text()
    if (text.length > 2_000_000) throw new Error('Produck sent a reply that is too large')
    let reply
    try {
      reply = JSON.parse(text)
    } catch {
      throw new Error(`Produck answered ${response.status} without JSON`)
    }
    if (reply?.error) throw new Error(typeof reply.error.message === 'string' ? reply.error.message : 'Produck refused the request')
    if (!reply?.result?.structuredContent) throw new Error('Produck answered without a result')
    return reply.result.structuredContent
  }

  async discover(goal) {
    const made = await this.tool('search', DISCOVER.replace('__GOAL__', () => JSON.stringify(goal)), 30000)
    if (made.error || !Array.isArray(made.result)) throw new Error(`Produck search failed: ${made.error ?? 'no list came back'}`)
    return made.result
  }

  // A service can fail inside a good reply, so the status that counts is the service's own.
  async call(routeId, { path = {}, query = {}, body } = {}) {
    const started = Date.now()
    const done = (result) => ({ ...result, ms: Date.now() - started })
    const request = { route_id: routeId }
    if (Object.keys(path).length) request.path_params = path
    if (Object.keys(query).length) request.query = query
    if (body) request.body = body
    try {
      const made = await this.tool('execute', `async () => produck.call(${JSON.stringify(request)})`)
      if (made.error) return done({ ok: false, status: 0, why: made.error })
      const result = made.result ?? {}
      if (result.error) return done({ ok: false, status: result.error === 'out_of_credits' ? 402 : 0, why: result.error })
      const status = result.status ?? 0
      if (status < 200 || status > 299) return done({ ok: false, status, why: `error ${status}` })
      return done({ ok: true, status, body: result.body })
    } catch (error) {
      return done({ ok: false, status: 0, why: error.name === 'TimeoutError' ? 'no answer in time' : error.message })
    }
  }
}
