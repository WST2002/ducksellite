import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, test } from 'node:test'
import { world } from '../support/world.js'

const GEO = 'open-meteo-geocoding:get:/v1/search'
const SKY = 'open-meteo:get:/v1/forecast'
const service = (id, route) => ({ id, name: id, routes: [{ id: route, access: 'public' }] })
let land
let site
let url

before(async () => {
  land = await world({
    search: (goal) => (goal.includes('coordinates') ? [service('open-meteo-geocoding', GEO)] : goal.includes('weather') ? [service('open-meteo', SKY)] : []),
    routes: { [GEO]: { body: { results: [{ name: '<img src=x onerror=alert(1)>', country: 'Japan', country_code: 'JP', latitude: 35.6, longitude: 139.6 }] } }, [SKY]: { body: { current: { temperature_2m: 9 } } } }
  })
  process.env.PRODUCK_API_KEY = 'secret-test-key'
  process.env.PRODUCK_MCP_URL = land.base
  process.env.ASKS_PER_MINUTE = '30'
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
const lines = async (response) => (await response.text()).trim().split('\n').map((line) => JSON.parse(line))

test('a question streams its steps and never leaks the key', async () => {
  const response = await post(JSON.stringify({ place: 'Tokyo', jobs: ['weather'] }), { 'x-forwarded-for': '10.0.0.1' })
  assert.equal(response.status, 200)
  const text = await response.clone().text()
  assert.ok(!text.includes('secret-test-key'))
  const events = await lines(response)
  assert.equal(events.at(-1).type, 'done')
  assert.equal(events.find((event) => event.type === 'answer' && event.job === 'weather').text, '9°C now')
})

test('markup in a place name comes back only as plain JSON text', async () => {
  const response = await post(JSON.stringify({ place: 'Tokyo', jobs: ['weather'] }), { 'x-forwarded-for': '10.0.0.2' })
  assert.match(response.headers.get('content-type'), /ndjson/)
  assert.equal((await lines(response)).find((event) => event.type === 'spot').name, '<img src=x onerror=alert(1)>')
})

test('broken, wrong and oversized requests are refused with a reason', async () => {
  for (const [body, status] of [['nonsense', 400], ['null', 400], ['[]', 200], ['"text"', 400], [JSON.stringify({ place: 'x'.repeat(5000) }), 400]]) {
    const response = await post(body, { 'x-forwarded-for': `10.1.0.${status}` })
    assert.equal(response.status, status, body.slice(0, 20))
    if (status === 400) assert.ok((await response.json()).error)
    else await response.text()
  }
  assert.equal((await fetch(url)).status, 405)
})

test('odd field types do not crash the agent', async () => {
  const response = await post(JSON.stringify({ place: ['Tokyo'], jobs: 'weather', amount: 'many', currency: { a: 1 }, grounded: 'open-meteo' }), { 'x-forwarded-for': '10.0.0.3' })
  assert.equal(response.status, 200)
  assert.equal((await lines(response)).at(-1).type, 'done')
})

test('one visitor is slowed after eight questions a minute, another is not', async () => {
  const statuses = []
  for (let turn = 0; turn < 10; turn += 1) {
    const response = await post(JSON.stringify({ place: 'Tokyo', jobs: ['weather'] }), { 'x-forwarded-for': '10.9.9.9' })
    statuses.push(response.status)
    await response.text()
  }
  assert.deepEqual(statuses.slice(8), [429, 429])
  assert.equal((await post(JSON.stringify({ place: 'Tokyo', jobs: ['weather'] }), { 'x-forwarded-for': '10.9.9.8' })).status, 200)
})

test('inventing a new address for every request does not get past the shared cap', async () => {
  const statuses = []
  for (let turn = 0; turn < 40; turn += 1) {
    const response = await post(JSON.stringify({ place: 'Tokyo', jobs: ['weather'] }), { 'x-forwarded-for': `172.16.${turn}.1` })
    statuses.push(response.status)
    await response.text()
  }
  assert.ok(statuses.includes(429))
  assert.equal(statuses.at(-1), 429)
})

test('junk and place-less requests never use up the quota of real questions', async () => {
  for (let turn = 0; turn < 12; turn += 1) {
    await (await post('junk', { 'x-forwarded-for': '10.7.7.7' })).text()
    await (await post(JSON.stringify({ jobs: ['weather'] }), { 'x-forwarded-for': '10.7.7.7' })).text()
  }
  await new Promise((resolve) => setTimeout(resolve, 10))
  const before = land.seen.length
  const response = await post(JSON.stringify({ jobs: ['weather'] }), { 'x-forwarded-for': '10.7.7.7' })
  assert.equal(response.status, 200)
  assert.equal((await lines(response))[0].type, 'stopped')
  assert.equal(land.seen.length, before)
})

test('an address the caller wrote in front of the real one is not believed', async () => {
  for (let turn = 0; turn < 8; turn += 1) await (await post(JSON.stringify({ place: 'Tokyo', jobs: ['weather'] }), { 'x-forwarded-for': `203.0.113.${turn}, 10.5.5.5` })).text()
  assert.equal((await post(JSON.stringify({ place: 'Tokyo', jobs: ['weather'] }), { 'x-forwarded-for': '203.0.113.99, 10.5.5.5' })).status, 429)
})

test('a wrong method is told which one to use', async () => {
  const get = await fetch(url)
  assert.equal(get.status, 405)
  assert.equal(get.headers.get('allow'), 'POST')
})
