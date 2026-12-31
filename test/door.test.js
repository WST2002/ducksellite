import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, test } from 'node:test'
import { world } from '../support/world.js'

const FX = 'frankfurter:get:/rates'
let land
let site
let url

before(async () => {
  land = await world({
    search: () => [{ id: 'frankfurter', name: 'Frankfurter', routes: [{ id: FX }] }],
    routes: { [FX]: { body: [{ date: new Date().toISOString().slice(0, 10), base: 'INR', quote: 'JPY', rate: 1.7 }] } }
  })
  process.env.PRODUCK_API_KEY = 'secret-test-key'
  process.env.PRODUCK_MCP_URL = land.base
  process.env.ASKS_PER_MINUTE = '1000'
  process.env.TRUST_PROXY = '1'
  const { default: ask } = await import('../api/ask.js')
  site = http.createServer((request, response) => ask(request, response))
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${site.address().port}/api/ask`
})

after(async () => {
  await new Promise((resolve) => site.close(resolve))
  await land.close()
})

const post = (body, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body })
const ask = JSON.stringify({ need: 'rate' })

test('another site, or a body that is not sent as JSON, is refused before anything is flown', async () => {
  const before = land.seen.length
  assert.equal((await post(ask, { origin: 'https://evil.example', 'x-forwarded-for': '10.3.3.3' })).status, 403)
  assert.equal((await post(ask, { origin: 'null', 'x-forwarded-for': '10.3.3.3' })).status, 403)
  assert.equal((await post(ask, { 'content-type': 'text/plain', 'x-forwarded-for': '10.3.3.3' })).status, 415)
  assert.equal(land.seen.length, before)
  const own = await post(ask, { origin: new URL(url).origin, 'x-forwarded-for': '10.3.3.3' })
  assert.equal(own.status, 200)
  await own.text()
  assert.ok(land.seen.length > before)
})

test('an address the caller wrote in front of the real one is not believed', async () => {
  for (let turn = 0; turn < 12; turn += 1) assert.equal((await post(ask, { 'x-forwarded-for': `203.0.113.${turn}, 10.5.5.5` })).status, 200)
  assert.equal((await post(ask, { 'x-forwarded-for': '203.0.113.99, 10.5.5.5' })).status, 429)
  assert.equal((await post(ask, { 'x-forwarded-for': '10.5.5.5, 10.6.6.6' })).status, 200)
})

test('a question that is refused before Produck does not use up the quota', async () => {
  for (let turn = 0; turn < 20; turn += 1) {
    const response = await post(JSON.stringify({ need: 'nonsense' }), { 'x-forwarded-for': '10.8.8.8' })
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, /Choose what to check/)
  }
  assert.equal((await post(ask, { 'x-forwarded-for': '10.8.8.8' })).status, 200)
})

test('a forwarded address is believed only when TRUST_PROXY is exactly 1', async () => {
  for (const value of ['0', 'false', '']) {
    process.env.TRUST_PROXY = value
    try {
      const first = await post(ask, { 'x-forwarded-for': `198.51.100.${value.length}` })
      await first.text()
      let refused = 0
      for (let turn = 0; turn < 14; turn += 1) {
        const response = await post(ask, { 'x-forwarded-for': `198.51.100.${10 + turn}` })
        refused += response.status === 429
        await response.text()
      }
      assert.ok(refused >= 3, `${JSON.stringify(value)}: ${refused} refused`)
    } finally {
      process.env.TRUST_PROXY = '1'
    }
  }
})
