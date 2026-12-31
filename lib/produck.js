const MCP = 'https://agentic.tryproduck.com/mcp'
const LARGEST = 2_000_000

// Runs inside Produck's search tool: who could do this job, best first, and what each one offers.
const DISCOVER = `async () => {
  const goal = __GOAL__
  const ranked = (await produck.search(goal, { limit: 5 })).providers ?? []
  return Promise.all(ranked.map(async (service) => {
    const found = await produck.search(goal, { provider: service.id, limit: 8 }).catch(() => null)
    return { id: service.id, name: service.name, unread: found === null, routes: (found?.candidates ?? []).map((c) => ({ id: c.routeId })) }
  }))
}`

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// 'unsent' means the router turned the request away before running it; 'unsure' means it may have run.
const again = (message, how) => Object.assign(new Error(message), { again: how })
const late = (error) => (error?.name === 'TimeoutError' || error?.name === 'AbortError' ? new Error('Produck did not answer in time') : null)

// Reads the reply piece by piece, so a reply that never ends is dropped instead of filling the memory.
async function textOf(response) {
  if (!response.body) return ''
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > LARGEST) throw new Error('Produck sent a reply that is too large')
    text += decoder.decode(chunk, { stream: true })
  }
  return text + decoder.decode()
}

// The router may answer as plain JSON or as an event stream whose last message carries the JSON.
function jsonOf(text, type) {
  if (!String(type).includes('text/event-stream')) return JSON.parse(text)
  const messages = text.split(/\r?\n\r?\n/).map((block) => block.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n')).filter(Boolean)
  return JSON.parse(messages.at(-1))
}

const SURVEY = `async () => {
  const goal = __GOAL__
  const wanted = __WANTED__
  const ranked = (await produck.search(goal, { limit: 5 })).providers ?? []
  return Promise.all(ranked.map(async (service) => {
    const found = await produck.search(goal, { provider: service.id, limit: 8 }).catch(() => null)
    // The ranking of routes moves between searches, so a route the check asks for by name is looked up by its own path too.
    const named = []
    for (const id of wanted.filter((id) => id.startsWith(service.id + ':') && !(found?.candidates ?? []).some((c) => c.routeId === id))) {
      const words = id.split(':').slice(2).join(' ').replace(/[^a-z0-9]+/gi, ' ').trim()
      const more = await produck.search(words, { provider: service.id, limit: 8 }).catch(() => null)
      named.push(...(more?.candidates ?? []).filter((c) => c.routeId === id))
    }
    return { id: service.id, name: service.name, unread: found === null, routes: [...named, ...(found?.candidates ?? [])].map((c) => ({ id: c.routeId, access: c.auth_status, proven: c.verified2xxCount, needs: (c.card?.requiredParams ?? []).map((q) => ({ name: q.name, in: q.in })), shape: c.card?.response ?? null })) }
  }))
}`

// One route by its own name: where it stands in the catalog, what it needs and what reply it declares.
const LOOKUP = `async () => {
  const goal = __GOAL__
  const provider = goal.split(':')[0]
  const words = goal.split(':').slice(2).join(' ').replace(/[^a-z0-9]+/gi, ' ').trim() || provider
  const found = await produck.search(words, { provider, limit: 8 }).catch(() => null)
  const c = (found?.candidates ?? []).find((each) => each.routeId === goal)
  return { route: c ? { id: c.routeId, access: c.auth_status, proven: c.verified2xxCount, needs: (c.card?.requiredParams ?? []).map((q) => ({ name: q.name, in: q.in })), shape: c.card?.response ?? null } : null }
}`

// Talks to the Produck MCP router through its two tools: search and execute.
export class Produck {
  constructor({ key, base = MCP, timeoutMs = 12000, waitMs = 400 }) {
    if (!key) throw new Error('PRODUCK_API_KEY is missing: create one at https://agentic.tryproduck.com/quickstart')
    Object.assign(this, { key, base, timeoutMs, waitMs, requests: 0 })
  }

  // One more try when the router says it is busy. A search, which costs nothing, is also repeated when the router
  // is unreachable or broken; an execute is not, because the first one may have run. A slow router is not asked twice.
  async tool(name, code, { timeoutMs = this.timeoutMs, tick, safe = false, still = () => true } = {}) {
    try {
      return await this.once(name, code, timeoutMs, tick)
    } catch (error) {
      if (error.again !== 'unsent' && !(safe && error.again)) throw error
      // Nothing is sent once the question's time is over.
      await sleep(this.waitMs)
      if (!still()) throw error
      return this.once(name, code, timeoutMs, tick)
    }
  }

  async once(name, code, timeoutMs, tick) {
    this.requests += 1
    tick?.()
    let response
    let text
    try {
      response = await fetch(this.base, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: this.requests, method: 'tools/call', params: { name, arguments: { code } } }),
        signal: AbortSignal.timeout(timeoutMs)
      })
      if (response.status === 401) throw new Error('Produck did not accept the API key (check PRODUCK_API_KEY)')
      // A key that works for other calls can still be refused for one service.
      if (response.status === 403) throw new Error('Produck did not allow this call for this key')
      if (response.status === 429) throw again('Produck is too busy right now', 'unsent')
      if (response.status >= 500) throw again(`Produck answered with error ${response.status}`, 'unsure')
      text = await textOf(response)
    } catch (error) {
      throw late(error) ?? (error instanceof TypeError ? again('Produck could not be reached', 'unsure') : error)
    }
    let reply
    try {
      reply = jsonOf(text, response.headers.get('content-type'))
    } catch {
      throw new Error(`Produck answered ${response.status} without JSON`)
    }
    if (reply?.error) throw new Error('Produck refused the request')
    if (!reply?.result?.structuredContent) throw new Error('Produck answered without a result')
    return reply.result.structuredContent
  }

  // The same list with what a check needs: how each route is reached, what it needs, and the shape it declares.
  async survey(goal, wanted, tick) {
    const made = await this.tool('search', SURVEY.replace('__GOAL__', () => JSON.stringify(goal)).replace('__WANTED__', () => JSON.stringify(wanted)), { timeoutMs: Math.max(this.timeoutMs, 20000), tick, safe: true })
    if (made.error || !Array.isArray(made.result)) throw new Error('Produck could not list the services for this job')
    return made.result
  }

  async lookup(id, tick) {
    const made = await this.tool('search', LOOKUP.replace('__GOAL__', () => JSON.stringify(id)), { timeoutMs: Math.max(this.timeoutMs, 15000), tick, safe: true })
    if (made.error || !made.result || typeof made.result !== 'object') throw new Error('Produck could not look this route up')
    return made.result.route ?? null
  }

  async discover(goal, tick) {
    const made = await this.tool('search', DISCOVER.replace('__GOAL__', () => JSON.stringify(goal)), { timeoutMs: Math.max(this.timeoutMs, 15000), tick, safe: true })
    if (made.error || !Array.isArray(made.result)) throw new Error('Produck could not list the services for this job')
    return made.result
  }

  // A service can fail inside a good reply, so the status that counts is the service's own.
  // A service that says it is too busy is asked once more.
  async call(routeId, { path = {}, query = {}, body } = {}, tick, still = () => true) {
    // Timed on a clock that never steps back.
    const started = performance.now()
    const request = { route_id: routeId }
    if (Object.keys(path).length) request.path_params = path
    if (Object.keys(query).length) request.query = query
    if (body) request.body = body
    let made = await this.fly(request, tick, still)
    if (made.status === 429 && still()) {
      await sleep(this.waitMs)
      if (!still()) return { ...made, ms: Math.round(performance.now() - started) }
      made = await this.fly(request, tick, still)
    }
    return { ...made, ms: Math.round(performance.now() - started) }
  }

  async fly(request, tick, still) {
    try {
      const made = await this.tool('execute', `async () => produck.call(${JSON.stringify(request)})`, { tick, still })
      if (made.error) return { ok: false, status: 0, why: 'Produck could not run the call' }
      const result = made.result ?? {}
      // Only a short code such as connect_required is passed on; anything longer could carry an address or a key.
      if (result.error) return { ok: false, status: result.error === 'out_of_credits' ? 402 : 0, why: typeof result.error === 'string' && /^[a-z_]{1,40}$/.test(result.error) ? result.error.replaceAll('_', ' ') : 'the service call failed' }
      if (!Number.isInteger(result.status)) return { ok: false, status: 0, why: 'no status came back' }
      if (result.status < 200 || result.status > 299) return { ok: false, status: result.status, why: `error ${result.status}` }
      return { ok: true, status: result.status, body: result.body }
    } catch (error) {
      return { ok: false, status: 0, why: error.message === 'Produck did not answer in time' ? 'no answer in time' : error.message }
    }
  }
}
