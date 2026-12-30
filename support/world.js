import http from 'node:http'

// A real HTTP server that speaks the Produck MCP router (tools search and execute),
// so every test runs the true client code and spends nothing.
export async function world({ search = {}, routes = {} } = {}) {
  const seen = []
  const server = http.createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => (raw += chunk))
    request.on('end', () => {
      if (!/^Bearer \S+$/.test(request.headers.authorization ?? '')) return response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"invalid_api_key"}')
      const { id, params } = JSON.parse(raw)
      const code = params.arguments.code
      const send = (made) => response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result: { structuredContent: made, isError: Boolean(made.error) } }))
      if (params.name === 'search') {
        seen.push({ tool: 'search', code })
        const goal = JSON.parse(code.match(/const goal = (".*")/)[1])
        const answer = typeof search === 'function' ? search(goal) : search[goal]
        return answer === 'DOWN' ? send({ result: null, error: 'search is down' }) : send({ result: answer ?? [], error: null })
      }
      const asked = JSON.parse(code.match(/produck\.call\((.*)\)$/s)[1])
      seen.push({ tool: 'execute', code, ...asked })
      const route = routes[asked.route_id]
      const made = typeof route === 'function' ? route(asked) : route
      if (!made) return send({ result: { status: 404, body: { error: 'route_not_found' } }, error: null })
      if (made.hang) return undefined
      if (made.refused) return send({ result: { error: made.refused }, error: null })
      if (made.crash) return send({ result: null, error: made.crash })
      return send({ result: { status: made.status ?? 200, body: made.body }, error: null })
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { base: `http://127.0.0.1:${server.address().port}`, seen, routes, close: () => new Promise((resolve) => server.close(resolve)) }
}
