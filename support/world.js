import http from 'node:http'

// A real HTTP server that speaks the Produck MCP router (tools search and execute),
// so every test runs the true client code and spends nothing.
// Like the router, it runs the code it is sent against a `produck` object with search() and call().
const FIELDS = ['route_id', 'path_params', 'query', 'body']
const shaped = (list) => Array.isArray(list) && list.every((service) => service && typeof service.id === 'string' && Array.isArray(service.routes) && service.routes.every((route) => route && typeof route.id === 'string'))
const run = (code, produck) => new Function('produck', `return (${code})()`)(produck)

export async function world({ search = {}, routes = {} } = {}) {
  const seen = []
  const server = http.createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => (raw += chunk))
    request.on('end', async () => {
      if (!/^Bearer \S+$/.test(request.headers.authorization ?? '')) return response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"invalid_api_key"}')
      const { id, params } = JSON.parse(raw)
      const code = params.arguments.code
      const send = (made) => response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result: { structuredContent: made, isError: Boolean(made.error) } }))
      if (params.name === 'search') {
        seen.push({ tool: 'search', code })
        const goal = JSON.parse(code.match(/const goal = (".*")/)[1])
        const list = typeof search === 'function' ? search(goal) : search[goal]
        if (list === 'DOWN') return send({ result: null, error: 'search is down' })
        // A list no real search could produce is handed back as it is, to test how the agent reads bad lists.
        if (!shaped(list ?? [])) return send({ result: list, error: null })
        const produck = {
          search: async (asked, { provider, limit } = {}) => {
            // A route may also be looked up by its own words, for one provider.
            if ((asked !== goal && !provider) || !Number.isInteger(limit)) throw new Error('search needs the goal and a limit')
            if (!provider) return { providers: (list ?? []).slice(0, limit).map(({ id: service, name }) => ({ id: service, name })) }
            const service = list.find((entry) => entry.id === provider)
            if (service.unread) throw new Error('this provider could not be searched')
            return { candidates: service.routes.slice(0, limit).map((route) => ({ routeId: route.id, auth_status: route.access ?? 'public', verified2xxCount: route.proven ?? 0, card: { requiredParams: route.needs ?? [], response: route.shape ?? null } })) }
          }
        }
        return run(code, produck).then((result) => send({ result, error: null }), (error) => send({ result: null, error: String(error.message) }))
      }
      const produck = {
        call: async (asked) => {
          const odd = Object.keys(asked).find((key) => !FIELDS.includes(key))
          if (odd || typeof asked.route_id !== 'string') throw new Error(`unknown field in call: ${odd ?? 'route_id missing'}`)
          seen.push({ tool: 'execute', code, ...asked })
          const route = routes[asked.route_id]
          const made = typeof route === 'function' ? route(asked) : route
          if (!made) return { status: 404, body: { error: 'route_not_found' } }
          if (made.hang) return new Promise(() => {})
          if (made.refused) return { error: made.refused }
          if (made.crash) throw new Error(made.crash)
          return { status: made.status ?? 200, body: made.body }
        }
      }
      return run(code, produck).then((result) => send({ result, error: null }), (error) => send({ result: null, error: String(error.message) }))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { base: `http://127.0.0.1:${server.address().port}`, seen, routes, close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve) }) }
}
