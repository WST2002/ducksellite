import http from 'node:http'

// A real HTTP server that speaks the Produck API, so every test runs the true client code and spends nothing.
export async function world({ search = {}, routes = {} } = {}) {
  const seen = []
  const server = http.createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => (raw += chunk))
    request.on('end', () => {
      const send = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(typeof body === 'string' ? body : JSON.stringify(body))
      const body = JSON.parse(raw)
      seen.push({ url: request.url, body })
      if (request.url.endsWith('/search/code')) {
        const goal = JSON.parse(body.code.match(/const goal = (".*")/)[1])
        const answer = typeof search === 'function' ? search(goal) : search[goal]
        return answer === 'DOWN' ? send(500, { error: 'search is down' }) : send(200, { result: answer ?? [] })
      }
      const route = routes[body.route_id]
      const made = typeof route === 'function' ? route(body) : route
      if (!made) return send(200, { status: 404, body: { error: 'route_not_found' } })
      if (made.hang) return undefined
      if (made.http) return send(made.http, made.raw ?? { error: made.error })
      return send(200, { status: made.status ?? 200, body: made.body })
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { base: `http://127.0.0.1:${server.address().port}`, seen, routes, close: () => new Promise((resolve) => server.close(resolve)) }
}
