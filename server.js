import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ask from './api/ask.js'

// Reads the key from the .env file next to this file, unless the key is already set.
try {
  if (!process.env.PRODUCK_API_KEY) process.loadEnvFile(fileURLToPath(new URL('.env', import.meta.url)))
} catch {
  // No .env file: the missing key is reported where it is needed.
}

const WEB = resolve(fileURLToPath(new URL('.', import.meta.url)), 'web')
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' }

async function page(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return response.writeHead(405, { allow: 'GET, HEAD' }).end()
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname)
  const file = resolve(join(WEB, path === '/' ? 'index.html' : path))
  if (!file.startsWith(WEB + sep)) return response.writeHead(403).end()
  try {
    const content = await readFile(file)
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': file.includes(`${sep}vendor${sep}`) ? 'public, max-age=86400' : 'no-cache' }).end(content)
  } catch {
    response.writeHead(404).end('Not found')
  }
}

const port = Number(process.env.PORT ?? 4320)
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('PORT must be a number from 0 to 65535')
  process.exit(1)
}
const server = http.createServer((request, response) => {
    const serve = request.url.split('?')[0] === '/api/ask' ? ask : page
    serve(request, response).catch(() => response.headersSent ? response.end() : response.writeHead(400).end())
  })
// A caller that opens a request and never finishes it is let go after 15 seconds.
server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is in use: start with another one, for example PORT=4321 npm start` : `The server could not start: ${error.message}`)
  process.exit(1)
})
server.requestTimeout = 15000
server.headersTimeout = 10000
server.listen(port, process.env.HOST ?? '127.0.0.1', () => {
    console.log(`Ducksellite is in orbit: http://localhost:${port}`)
    if (!process.env.PRODUCK_API_KEY) console.log('PRODUCK_API_KEY is missing: put it in .env, questions will not be answered until then')
  })
