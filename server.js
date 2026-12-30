import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ask from './api/ask.js'

const WEB = resolve(fileURLToPath(new URL('.', import.meta.url)), 'web')
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' }

async function page(request, response) {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname)
  const file = resolve(join(WEB, path === '/' ? 'index.html' : path))
  if (!file.startsWith(WEB + sep)) return response.writeHead(403).end()
  try {
    const content = await readFile(file)
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': file.includes(`${sep}vendor${sep}`) ? 'public, max-age=86400' : 'no-cache' }).end(content)
  } catch {
    response.writeHead(404).end('Not found')
  }
}

const port = Number(process.env.PORT ?? 4320)
const server = http.createServer((request, response) => {
    const serve = request.url.split('?')[0] === '/api/ask' ? ask : page
    serve(request, response).catch(() => response.headersSent ? response.end() : response.writeHead(400).end())
  })
// A caller that opens a request and never finishes it is let go after 15 seconds.
server.requestTimeout = 15000
server.headersTimeout = 10000
server.listen(port, process.env.HOST ?? '127.0.0.1', () => {
    console.log(`Ducksellite is in orbit: http://localhost:${port}`)
    if (!process.env.PRODUCK_API_KEY) console.log('PRODUCK_API_KEY is missing: put it in .env, questions will not be answered until then')
  })
