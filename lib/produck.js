const BASE = 'https://agentic.tryproduck.com/api/v1'

// Runs inside Produck: who could do this job, best first, and what each one offers.
const DISCOVER = `async () => {
  const goal = __GOAL__
  const ranked = (await produck.search(goal, { limit: 5 })).providers ?? []
  return Promise.all(ranked.map(async (service) => {
    const found = await produck.search(goal, { provider: service.id, limit: 8 }).catch(() => null)
    return { id: service.id, name: service.name, routes: (found?.candidates ?? []).map((c) => ({ id: c.routeId, access: c.auth_status })) }
  }))
}`

export class Produck {
  constructor({ key, base = BASE, timeoutMs = 12000 }) {
    if (!key) throw new Error('PRODUCK_API_KEY is missing: create one at https://agentic.tryproduck.com/quickstart')
    Object.assign(this, { key, base, timeoutMs, requests: 0 })
  }

  async post(path, body, timeoutMs = this.timeoutMs) {
    this.requests += 1
    const response = await fetch(`${this.base}/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    })
    const text = await response.text()
    try {
      return { status: response.status, data: JSON.parse(text) }
    } catch {
      throw new Error(`Produck answered ${response.status} without JSON`)
    }
  }

  async discover(goal) {
    const { status, data } = await this.post('search/code', { code: DISCOVER.replace('__GOAL__', () => JSON.stringify(goal)) }, 30000)
    if (status !== 200 || data.error || !Array.isArray(data.result)) throw new Error(`Produck search failed: ${data.error?.message ?? data.error ?? status}`)
    return data.result
  }

  // A service can fail inside a 200, so the status that counts is the inner one.
  async call(routeId, { path = {}, query = {}, body } = {}) {
    const started = Date.now()
    const done = (result) => ({ ...result, ms: Date.now() - started })
    try {
      const request = { route_id: routeId }
      if (Object.keys(path).length) request.path_params = path
      if (Object.keys(query).length) request.query = query
      if (body) request.body = body
      const { status, data } = await this.post('call', request)
      if (status !== 200) return done({ ok: false, status, why: data.error ?? `error ${status}` })
      const inner = data.status ?? 0
      if (inner < 200 || inner > 299) return done({ ok: false, status: inner, why: data.body?.error ?? `error ${inner}` })
      return done({ ok: true, status: inner, body: data.body })
    } catch (error) {
      return done({ ok: false, status: 0, why: error.name === 'TimeoutError' ? 'no answer in time' : error.message })
    }
  }
}
