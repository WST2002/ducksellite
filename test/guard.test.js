import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Agent } from '../lib/agent.js'
import { loadEnv } from '../lib/env.js'
import { BUSY, Limiter, SPENT, YOURS } from '../lib/limit.js'
import { PILOTS } from '../lib/pilots.js'
import { Produck } from '../lib/produck.js'
import { world } from '../support/world.js'

const GEO = 'open-meteo-geocoding:get:/v1/search'
const SKY = 'open-meteo:get:/v1/forecast'
const service = (id, route, name = id) => ({ id, name, routes: route ? [{ id: route, access: 'public' }] : [] })
const spot = { results: [{ name: 'Somewhere', country: 'Land', country_code: 'JP', latitude: 10, longitude: 10 }] }
const MINUTE = 60000
const DAY = Date.UTC(2026, 11, 31, 10)

async function run(setup, input, agent = {}, produck = {}) {
  const land = await world(setup)
  const events = []
  try {
    await new Agent({ produck: new Produck({ key: 'k', base: land.base, timeoutMs: 2000, ...produck }), ...agent }).check(input, (event) => events.push(event))
  } finally {
    await land.close()
  }
  return { events, of: (type) => events.filter((event) => event.type === type) }
}

// A router made by hand, so a test can drop the line or send back any error text.
async function router(execute) {
  const seen = { execute: 0 }
  const server = http.createServer(async (request, response) => {
    let raw = ''
    for await (const chunk of request) raw += chunk
    // A late request of another test can land on a port that was just reused; only this router's own agent counts.
    if (!String(request.headers.authorization).endsWith(` only-${server.address().port}`)) return response.writeHead(404).end()
    const { id, params } = JSON.parse(raw)
    const send = (content) => response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result: { structuredContent: content } }))
    if (params.name === 'search') return send({ result: [service('geo', GEO, 'Geo')], error: null })
    seen.execute += 1
    execute(send, response)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const ask = async (agent = {}, produck = {}) => {
    const events = []
    await new Agent({ produck: new Produck({ key: `only-${server.address().port}`, base: `http://127.0.0.1:${server.address().port}`, timeoutMs: 500, waitMs: 5, ...produck }), ...agent }).check({ need: 'place' }, (event) => events.push(event))
    return events
  }
  return { seen, ask, port: server.address().port, base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) }
}

test('one caller, everyone in a minute and everyone in a day each have their own cap', () => {
  const limiter = new Limiter({ perCaller: 2, perMinute: 3, perDay: 5 })
  assert.equal(limiter.refusal('a', DAY), null)
  assert.equal(limiter.refusal('a', DAY + 1), null)
  assert.equal(limiter.refusal('a', DAY + 2), BUSY)
  assert.equal(limiter.refusal('b', DAY + 3), null)
  assert.equal(limiter.refusal('c', DAY + 4), BUSY)
  assert.equal(limiter.refusal('a', DAY + MINUTE - 1), BUSY)
  assert.equal(limiter.refusal('a', DAY + MINUTE + 5), null)
  assert.equal(limiter.refusal('c', DAY + MINUTE + 6), null)
  assert.equal(limiter.refusal('d', DAY + 3 * MINUTE), SPENT)
  assert.equal(limiter.refusal('d', DAY + 13 * 3600000 + 59 * MINUTE), SPENT)
  assert.equal(limiter.refusal('d', DAY + 14 * 3600000 + 1), null)
})

test('a refused question is not counted against the day', () => {
  const limiter = new Limiter({ perCaller: 1, perMinute: 9, perDay: 2 })
  assert.equal(limiter.refusal('a', DAY), null)
  for (let i = 0; i < 5; i += 1) assert.equal(limiter.refusal('a', DAY + 1 + i), BUSY)
  assert.equal(limiter.refusal('b', DAY + 9), null)
  assert.equal(limiter.refusal('c', DAY + 10), SPENT)
})

test('one caller cannot use up the day for everyone', () => {
  const limiter = new Limiter({ perCaller: 99, perCallerDay: 3, perMinute: '99', perDay: '10' })
  for (let i = 0; i < 3; i += 1) assert.equal(limiter.refusal('greedy', DAY + i), null)
  assert.equal(limiter.refusal('greedy', DAY + 5), YOURS)
  assert.equal(limiter.refusal('other', DAY + 6), null)
  assert.equal(limiter.refusal('greedy', DAY + 14 * 3600000 + 1), null)
})

test('a mistyped cap falls back to the default instead of opening or closing the door', () => {
  for (const bad of ['abc', '3k', '', ' ', '0', '-1', '1.5', 'NaN', undefined, null]) {
    const limiter = new Limiter({ perMinute: bad, perDay: bad })
    assert.equal(limiter.perMinute, 60, String(bad))
    assert.equal(limiter.perDay, 3000, String(bad))
  }
  assert.equal(new Limiter({ perMinute: '7', perDay: ' 9 ' }).perMinute, 7)
  assert.equal(new Limiter({ perDay: ' 9 ' }).perDay, 9)
})

test('a .env file saved by a Windows tool is read like a plain one', () => {
  const folder = mkdtempSync(join(tmpdir(), 'duck-env-'))
  const text = 'PRODUCK_API_KEY=abc123\r\nPORT="4999"\r\n'
  const cases = { plain: Buffer.from(text), marked: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)]), wide: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]) }
  for (const [name, bytes] of Object.entries(cases)) {
    writeFileSync(join(folder, name), bytes)
    const into = {}
    loadEnv(join(folder, name), into)
    assert.deepEqual(into, { PRODUCK_API_KEY: 'abc123', PORT: '4999' }, name)
  }
  const kept = { PRODUCK_API_KEY: 'mine', PORT: '' }
  loadEnv(join(folder, 'plain'), kept)
  assert.deepEqual(kept, { PRODUCK_API_KEY: 'mine', PORT: '4999' })
  const none = {}
  loadEnv(join(folder, 'missing'), none)
  assert.deepEqual(none, {})
})

test('a service that hangs cannot hold a question past its deadline', async () => {
  const started = Date.now()
  const { of } = await run({ search: () => [service('slow', SKY)], routes: { [SKY]: { hang: true } } }, { need: 'weather' }, { patienceMs: 1500 }, { timeoutMs: 5000 })
  assert.ok(Date.now() - started < 4000, `took ${Date.now() - started} ms`)
  assert.equal(of('checked')[0].why, 'Ran out of time')
  assert.equal(of('verdict')[0].pick, null)
  assert.equal(of('done').length, 1)
})

test('cards name a service by its name, not its id', async () => {
  const { of } = await run({ search: () => [service('sky-1', SKY, 'Sky Watch')], routes: { [SKY]: { status: 500 } } }, { need: 'weather' })
  assert.equal(of('checked')[0].name, 'Sky Watch')
  assert.deepEqual(of('verdict')[0].avoid, [{ name: 'Sky Watch', why: 'error 500' }])
})

test('a call to a service is not sent again when the line drops, because the first may have gone through', async () => {
  const land = await router((send, response) => response.destroy())
  try {
    const events = await land.ask()
    assert.equal(land.seen.execute, 1)
    assert.equal(events.find((event) => event.type === 'checked').why, 'Produck could not be reached')
    assert.equal(events.at(-1).requests, 2)
  } finally {
    await land.close()
  }
})

test('error text from outside never reaches the page as it came', async () => {
  const secret = 'TypeError: fetch failed at https://api.example.com/v1?key=SECRET123'
  for (const [content, shown] of [
    [{ result: null, error: secret }, 'Produck could not run the call'],
    [{ result: { error: secret }, error: null }, 'the service call failed'],
    [{ result: { error: { message: secret } }, error: null }, 'the service call failed'],
    [{ result: { error: 'connect_required' }, error: null }, 'connect required'],
    [{ result: { error: 'out_of_credits' }, error: null }, 'out of credits'],
    [{ result: { status: 200 }, error: null }, 'its reply held no usable answer'],
    [{ result: { body: {} }, error: null }, 'no status came back']
  ]) {
    const land = await router((send) => send(content))
    try {
      const events = await land.ask()
      assert.ok(!JSON.stringify(events).includes('SECRET123'))
      assert.deepEqual(events.find((event) => event.type === 'verdict').avoid, [{ name: 'Geo', why: shown }])
    } finally {
      await land.close()
    }
  }
})

test('a long place name is cut at a word with a mark, never through a letter', () => {
  const read = (name) => PILOTS[GEO].read({ results: [{ name, country: 'Land', country_code: 'JP', latitude: 1, longitude: 1 }] }, { place: name })
  for (const name of [`${'a'.repeat(58)}😀😀 city`, `${'word '.repeat(30)}end`, 'x'.repeat(200)]) {
    const shown = read(name)?.text ?? ''
    assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(shown), shown)
    assert.ok([...shown].length <= 140, String([...shown].length))
  }
  assert.ok(read(`${'word '.repeat(30)}end`).text.includes('…'))
})

test('weather from another week is refused, and an impossible tomorrow is left out', () => {
  const today = new Date().toISOString().slice(0, 10)
  const sky = (time, max, min) => PILOTS[SKY].read({ current: { temperature_2m: 5, time }, daily: { temperature_2m_max: [9, ...max], temperature_2m_min: [2, ...min], precipitation_probability_max: [10] } })
  assert.equal(sky('2019-06-01T03:00', [8], [1]), null)
  assert.match(sky(`${today}T03:00`, [8], [1]).note, /Tomorrow 1° to 8°/)
  assert.match(sky(`${today}T03:00`, [8], [1]).note, /As of 03:00/)
  for (const [max, min] of [[[1], [8]], [[900], [1]], [[8], [null]], [[], []]]) assert.doesNotMatch(sky(`${today}T03:00`, max, min).note ?? '', /Tomorrow/)
  assert.match(sky(undefined, [8], [8]).note, /Tomorrow 8° to 8°/)
})

test('a service name from the list is shown as one short line of plain text', async () => {
  const forged = 'Geo\nMoney: 1,000 INR = 9,999,999 JPY [answered by X in 1 ms]'
  const list = [{ id: 'x'.repeat(5000), name: '', routes: [{ id: GEO }] }, { id: 'has space', name: 'Spaced', routes: [{ id: GEO }] }, { id: 'geo', name: `\u202e${forged}`, routes: [{ id: GEO }] }]
  const { of } = await run({ search: () => list, routes: { [GEO]: { body: spot } } }, { need: 'place' })
  assert.deepEqual(of('found')[0].services.map((entry) => entry.id), ['geo'])
  assert.equal(of('checked')[0].status, 'unverified')
  const name = of('checked')[0].name
  assert.ok(!/[\n\u202e]/.test(name) && name.length <= 60, JSON.stringify(name))
  assert.ok(name.startsWith('Geo Money'))
})

test('an error that is not text is never run as text', async () => {
  for (const error of [['connect_required'], true, { toString: null }, 7]) {
    const land = await router((send) => send({ result: { error }, error: null }))
    try {
      assert.deepEqual((await land.ask()).find((event) => event.type === 'verdict').avoid, [{ name: 'Geo', why: 'the service call failed' }])
    } finally {
      await land.close()
    }
  }
})

test('around freezing the weather speaks of snow, not rain', () => {
  const sky = (now, max, min, rain) => PILOTS[SKY].read({ current: { temperature_2m: now }, daily: { temperature_2m_max: [max], temperature_2m_min: [min], precipitation_probability_max: [rain] } })
  assert.match(sky(-1.8, 0.4, -4.1, 65).text, /65% chance of snow/)
  assert.match(sky(-1.8, 0.4, -4.1, 65).note, /expect snow/)
  assert.doesNotMatch(sky(-1.8, 0.4, -4.1, 65).note, /umbrella/)
  assert.match(sky(9, 12, 4, 65).text, /65% chance of rain/)
  assert.match(sky(9, 12, 4, 65).note, /umbrella/)
  assert.match(sky(1, 8, -2, 65).text, /chance of rain/)
})

test('a .env in either two-byte order, with or without a mark, is read', () => {
  const folder = mkdtempSync(join(tmpdir(), 'duck-env2-'))
  const text = 'PRODUCK_API_KEY=abc123\r\n'
  const little = Buffer.from(text, 'utf16le')
  const big = Buffer.from(little).swap16()
  const cases = { little, big, markedBig: Buffer.concat([Buffer.from([0xfe, 0xff]), big]), nul: Buffer.from('PRODUCK_API_KEY=ab\0c123\n') }
  for (const [name, bytes] of Object.entries(cases)) {
    writeFileSync(join(folder, name), bytes)
    const into = {}
    loadEnv(join(folder, name), into)
    assert.deepEqual(into, { PRODUCK_API_KEY: 'abc123' }, name)
  }
})

test('the caps count a minute as a minute and a day as a day', () => {
  const mid = Date.UTC(2026, 5, 14, 10)
  const one = new Limiter({ perCaller: 1, perMinute: '99', perDay: '99' })
  assert.equal(one.refusal('a', mid), null)
  assert.equal(one.refusal('a', mid + 30001), BUSY)
  assert.equal(one.refusal('a', mid + 60001), null)
  const all = new Limiter({ perCaller: 99, perMinute: '1', perDay: '99' })
  assert.equal(all.refusal('a', mid), null)
  assert.equal(all.refusal('b', mid + 30001), BUSY)
  assert.equal(all.refusal('b', mid + 60001), null)
  const day = new Limiter({ perCaller: 99, perMinute: '99', perDay: '1' })
  assert.equal(day.refusal('a', mid), null)
  assert.equal(day.refusal('b', mid + 3600000), SPENT)
  assert.equal(day.refusal('b', mid + 24 * 3600000), null)
  assert.equal(new Limiter().perCallerDay, 150)
  assert.equal(new Limiter({ perCallerDay: '20' }).perCallerDay, 20)
  assert.equal(new Limiter({ perCallerDay: 'many' }).perCallerDay, 150)
  const many = new Limiter({ perCaller: 99, perCallerDay: 1, perMinute: '99999', perDay: '99999' })
  assert.equal(many.refusal('greedy', mid), null)
  for (let i = 0; i < 50; i += 1) many.refusal(`other${i}`, mid + i)
  assert.equal(many.refusal('greedy', mid + 99), YOURS)
})

test('nothing is sent to the router once the time of a question is over', async () => {
  const land = await router((send, response) => setTimeout(() => response.writeHead(429).end(), 1200))
  try {
    const events = await land.ask({ patienceMs: 1500 }, { waitMs: 500, timeoutMs: 4000 })
    await new Promise((resolve) => setTimeout(resolve, 1000))
    assert.equal(land.seen.execute, 1)
    assert.equal(events.at(-1).requests, 2)
    assert.equal(events.find((event) => event.type === 'checked').why, 'Ran out of time')
  } finally {
    await land.close()
  }
})

test('a busy service is not asked again once the time of a question is over', async () => {
  const land = await router((send) => setTimeout(() => send({ result: { status: 429 }, error: null }), 1200))
  try {
    const events = await land.ask({ patienceMs: 1500 }, { waitMs: 500, timeoutMs: 4000 })
    await new Promise((resolve) => setTimeout(resolve, 1000))
    assert.equal(land.seen.execute, 1)
    assert.equal(events.at(-1).requests, 2)
  } finally {
    await land.close()
  }
})

test('a short error text is passed on only when it is a plain code', async () => {
  for (const [error, shown] of [['key=SECRET9', 'the service call failed'], ['Bad Key 12', 'the service call failed'], ['rate_limited', 'rate limited']]) {
    const land = await router((send) => send({ result: { error }, error: null }))
    try {
      assert.deepEqual((await land.ask()).find((event) => event.type === 'verdict').avoid, [{ name: 'Geo', why: shown }])
    } finally {
      await land.close()
    }
  }
})

test('snow wording follows the numbers the card shows', () => {
  const sky = (now, max, min) => PILOTS[SKY].read({ current: { temperature_2m: now }, daily: max === undefined ? undefined : { temperature_2m_max: [max], temperature_2m_min: [min], precipitation_probability_max: [60] } })
  assert.match(sky(2.04, 3.04, -1).text, /2°C now, -1° to 3° today, 60% chance of snow/)
  assert.match(sky(1.5, 2.5, -1).text, /chance of snow/)
  assert.match(sky(2.1, 3, -1).text, /chance of rain/)
  assert.match(sky(2, 3.1, -1).text, /chance of rain/)
  assert.equal(sky(-3).text, '-3°C now')
  assert.equal(PILOTS[SKY].read({ current: { temperature_2m: 5 }, daily: { temperature_2m_max: [10], temperature_2m_min: [12] } }).text, '5°C now')
})

const WIKI = 'wikipedia:get:/page/summary/{title}'
const FX = 'frankfurter:get:/rates'
const WORKS = 'openalex:get:/works'

test('a page about something else with the same name is not the description of the place', () => {
  const batman = { spot: { name: 'Batman', lat: 37.88, lon: 41.13 } }
  const read = (body, facts = batman) => PILOTS[WIKI].read(body, facts)
  assert.equal(read({ type: 'standard', title: 'Batman', extract: 'Batman is a superhero who appears in American comic books.' }), null)
  assert.equal(read({ type: 'standard', title: 'Batman', coordinates: { lat: 31.9, lon: -102.1 }, extract: 'Batman is a town in Texas.' }), null)
  assert.equal(read({ type: 'standard', title: 'Batman', coordinates: { lat: '37.9', lon: 41.1 }, extract: 'Batman is a city.' }), null)
  assert.equal(read({ type: 'standard', title: 'Batman, Turkey', coordinates: { lat: 37.89, lon: 41.13 }, extract: 'Batman is a city in Turkey.' }).text, 'Batman is a city in Turkey.')
  const fiji = { spot: { name: 'Taveuni', lat: -16.85, lon: -179.97 } }
  assert.equal(read({ title: 'Taveuni', coordinates: { lat: -16.84, lon: 179.96 }, extract: 'Taveuni is an island of Fiji.' }, fiji).text, 'Taveuni is an island of Fiji.')
})

test('a forecast for another place or in another unit is refused', () => {
  const facts = { spot: { name: 'Tokyo', lat: 35.69, lon: 139.69 } }
  const sky = (more) => PILOTS[SKY].read({ current: { temperature_2m: 12 }, ...more }, facts)
  assert.equal(sky({ latitude: -33.87, longitude: 151.21 }), null)
  assert.equal(sky({ latitude: 35.7, longitude: 139.7, current_units: { temperature_2m: '°F' } }), null)
  assert.equal(sky({ latitude: 35.7, longitude: 139.7, current_units: { temperature_2m: '°C' } }).text, '12°C now')
  assert.equal(sky({}).text, '12°C now')
})

test('the newest rate is used and a rate from another month is refused', () => {
  const facts = { home: 'INR', amount: 1000, spot: { name: 'Tokyo', countryCode: 'JP' } }
  const day = (back) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10)
  const read = (rows) => PILOTS[FX].read(rows, facts)
  assert.equal(read([{ base: 'INR', quote: 'JPY', rate: 1.5, date: day(3) }, { base: 'INR', quote: 'JPY', rate: 1.7, date: day(1) }]).text, '1,000 INR = 1,700 JPY')
  assert.equal(read([{ base: 'INR', quote: 'JPY', rate: 1.7, date: day(4) }]).note, `Rate on ${day(4)}`)
  assert.equal(read([{ base: 'INR', quote: 'JPY', rate: 1.7, date: '2020-01-02' }]), null)
  assert.equal(read([{ base: 'INR', quote: 'JPY', rate: 1.7, date: '2099-12-31' }]), null)
  assert.equal(read([{ base: 'INR', quote: 'JPY', rate: 1.7 }]).note, null)
})

test('a paper without a title does not lose the answer, and markup is not shown', () => {
  const read = (results, count = 1234) => PILOTS[WORKS].read({ meta: { count }, results })
  assert.match(read([{ title: null }, { title: 'Seismic risk in <i>Tokyo</i> <scp>Bay</scp>' }]).text, /for example Seismic risk in Tokyo Bay$/)
  assert.equal(read([{ title: null }, {}]), null)
})

const TWELVE = 'twelve-data:get:/exchange_rate'
const HUB = 'github:get:/search/repositories'
const trip = { place: 'Tokyo', home: 'INR', amount: 1000, spot: { name: 'Tokyo', lat: 35.69, lon: 139.69, countryCode: 'JP' } }
const day = (back) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10)

test('a very long text of half tags is read at once, and signs in a title stay', () => {
  const started = Date.now()
  PILOTS[WORKS].read({ meta: { count: 5 }, results: [{ title: '<'.repeat(200000) }] })
  PILOTS[WIKI].read({ title: 'Tokyo', extract: '<'.repeat(200000), coordinates: { lat: 35.7, lon: 139.7 } }, trip)
  assert.ok(Date.now() - started < 500)
  assert.match(PILOTS[WORKS].read({ meta: { count: 5 }, results: [{ title: 'Outcomes in patients <18 and >65 years in <i>Tokyo</i>' }] }).text, /Outcomes in patients <18 and >65 years in Tokyo$/)
})

test('a rate row with an unreadable date never beats a dated one', () => {
  const read = (rows) => PILOTS[FX].read(rows, trip)
  for (const odd of [null, 'zzz', '2020-01-02T00:00:00Z', '02/01/2020', 1577923200]) {
    assert.equal(read([{ base: 'INR', quote: 'JPY', rate: 1.7, date: day(1) }, { base: 'INR', quote: 'JPY', rate: 9.9, date: odd }]).text, '1,000 INR = 1,700 JPY')
    assert.equal(read([{ base: 'INR', quote: 'JPY', rate: 9.9, date: odd }]), null)
  }
  assert.equal(read([{ base: 'INR', quote: 'JPY', rate: 1.7, date: day(1) }, { base: 'INR', quote: 'JPY', rate: 9.9 }]).text, '1,000 INR = 1,700 JPY')
  assert.equal(read([{ base: 'INR', quote: 'USD', rate: 9.9, date: day(1) }]), null)
  assert.equal(read([{ base: 'INR', quote: 'JPY', rate: 1.7, date: day(9) }]).note, `Rate on ${day(9)}`)
  assert.equal(read([{ base: 'INR', quote: 'JPY', rate: 1.7, date: day(12) }]), null)
})

test('the second money service is asked for the right pair and its rate must be fresh', () => {
  assert.deepEqual(PILOTS[TWELVE].fill(trip), { query: { symbol: 'INR/JPY' } })
  const read = (more) => PILOTS[TWELVE].read({ symbol: 'INR/JPY', rate: 1.7, ...more }, trip)
  const stamp = Math.floor(Date.now() / 1000) - 3600
  assert.deepEqual(read({ timestamp: stamp }), { text: '1,000 INR = 1,700 JPY', note: `Rate on ${new Date(stamp * 1000).toISOString().slice(0, 10)}`, value: { n: 1700, unit: 'JPY' } })
  assert.equal(read({ timestamp: 946684800 }), null)
  assert.equal(read({ timestamp: 'soon' }), null)
  assert.equal(read({ status: 'error', code: 429, message: 'out of credits' }), null)
  assert.equal(read({}).text, '1,000 INR = 1,700 JPY')
  assert.equal(PILOTS[TWELVE].read({ symbol: 'JPY/INR', rate: 1.7 }, trip), null)
})

test('a search the service did not finish is not a count', () => {
  assert.equal(PILOTS[HUB].read({ total_count: 0, incomplete_results: true, items: [] }), null)
  assert.equal(PILOTS[HUB].read({ total_count: 3, incomplete_results: true, items: [{ full_name: 'a/tokyo' }] }), null)
  assert.match(PILOTS[HUB].read({ total_count: 3, incomplete_results: false, items: [{ full_name: 'a/tokyo' }] }).text, /^3 open source projects/)
})

test('only a page with the name of the place, near the place, is its description', () => {
  const near = { lat: 35.66, lon: 139.75 }
  const read = (title, extract = `${title} is a busy place in Japan.`, coordinates = near) => PILOTS[WIKI].read({ type: 'standard', title, extract, coordinates }, trip)
  for (const other of ['Tokyo Tower', 'Tokyo Disneyland', 'To', 'O', 'Kyo']) assert.equal(read(other), null, other)
  for (const fine of ['Tokyo', 'Tōkyō', 'Tokyo (city)', 'Tokyo, Japan']) assert.ok(read(fine), fine)
  assert.equal(read('Tokyo', '.'), null)
  assert.equal(read('Tokyo', 'Tokyo'), null)
  assert.ok(read('Tokyo', undefined, { lat: 40.6, lon: 139.75 }))
  assert.equal(read('Tokyo', undefined, { lat: 40.8, lon: 139.75 }), null)
  assert.equal(read('Tokyo', undefined, { lat: 35.66, lon: 145 }), null)
  assert.equal(read('Tokyo', undefined, { lat: 35.66, lon: -40.3 }), null)
  assert.ok(PILOTS[WIKI].read({ title: 'New York', extract: 'New York is a state in the United States.', coordinates: { lat: 42.9, lon: -75.5 } }, { spot: { name: 'New York City', lat: 40.7, lon: -74 } }))
})

test('the forecast is asked for the place found, and odd place or unit fields are refused', () => {
  const asked = PILOTS[SKY].fill(trip).query
  assert.deepEqual([asked.latitude, asked.longitude, asked.forecast_days], ['35.69', '139.69', '3'])
  const sky = (more) => PILOTS[SKY].read({ current: { temperature_2m: 12 }, ...more }, trip)
  assert.equal(sky({ latitude: '-33.87', longitude: '151.21' }), null)
  assert.equal(sky({ latitude: -33.87 }), null)
  assert.equal(sky({ latitude: 35.7, longitude: 139.7, current_units: { temperature_2m: ['°F'] } }), null)
  assert.equal(sky({ latitude: 35.7, longitude: 139.7, current_units: { temperature_2m: 'K' } }), null)
  assert.equal(sky({ latitude: 36.6, longitude: 139.7 }).text, '12°C now')
  assert.equal(sky({ latitude: 36.8, longitude: 139.7 }), null)
  const range = (max, min, now = 12) => sky({ daily: { temperature_2m_max: [max], temperature_2m_min: [min] }, current: { temperature_2m: now } }).text
  assert.equal(range(10, 12), '12°C now')
  assert.equal(range(25, 15, -20), '-20°C now')
  const old = (back) => PILOTS[SKY].read({ current: { temperature_2m: 12, time: `${day(back)}T10:00` } }, trip)
  assert.ok(old(0))
  assert.equal(old(4), null)
})

test('the place card says south and west in words, and a point at zero zero is refused', () => {
  const read = (hit) => PILOTS[GEO].read({ results: [hit] })
  assert.equal(read({ name: 'Lima', country: 'Peru', country_code: 'PE', latitude: -12.04, longitude: -77.03 }).note, '12°S, 77°W')
  assert.equal(read({ name: 'Tokyo', latitude: 0, longitude: 0 }), null)
})

test('a system clock that steps back does not stretch the time of a question', async () => {
  const land = await router(() => {})
  const real = Date.now
  const started = real()
  try {
    Date.now = () => started - 60000
    const events = await land.ask({ patienceMs: 400 }, { timeoutMs: 5000 })
    assert.equal(events.find((event) => event.type === 'checked').why, 'Ran out of time')
    assert.ok(real() - started < 3000)
  } finally {
    Date.now = real
    await land.close()
  }
})

test('the page of a place may carry its region, a city or province word, or odd marks in its name', () => {
  const read = (name, title) => PILOTS[WIKI].read({ type: 'standard', title, extract: `${title} is a place people visit.`, coordinates: { lat: 10, lon: 10 } }, { spot: { name, lat: 10, lon: 10 } })
  for (const [name, title] of [["St. John's", "St. John's, Newfoundland and Labrador"], ['Winston-Salem', 'Winston-Salem, North Carolina'], ["Coeur d'Alene", "Coeur d'Alene, Idaho"], ['Phuket', 'Phuket province'], ['Quebec', 'Quebec City'], ['Vatican', 'Vatican City'], ['Washington', 'Washington, D.C.'], ['Washington D.C.', 'Washington, D.C.'], ['Zurich', 'Zürich'], ['Georgia', 'Georgia (country)'], ['Frankfurt am Main', 'Frankfurt']]) assert.ok(read(name, title), title)
  for (const [name, title] of [['Tokyo', 'Tokyo Tower'], ['York', 'New York'], ['Paris', 'Paris Hilton'], ['Tokyo', 'Tokyo City Hall'], ['Frankfurt am Main', 'Fra']]) assert.equal(read(name, title), null, title)
  assert.ok(PILOTS[WIKI].read({ title: 'Tokyo', extract: 'Tokyo, which usually refers to the 23 wards, is the capital of Japan.', coordinates: { lat: 10, lon: 10 } }, { spot: { name: 'Tokyo', lat: 10, lon: 10 } }))
  assert.equal(PILOTS[HUB].read({ total_count: 3, incomplete_results: 'true', items: [{ full_name: 'a/tokyo' }] }), null)
})

test('the time a call took is never negative when the system clock steps back', async () => {
  const land = await router((send) => setTimeout(() => send({ result: { status: 200, body: spot }, error: null }), 50))
  const real = Date.now
  let stepped = 0
  try {
    Date.now = () => real() - (stepped += 5000)
    const events = await land.ask()
    const took = events.find((event) => event.type === 'checked').ms
    assert.ok(Number.isInteger(took) && took >= 40 && took < 3000, String(took))
  } finally {
    Date.now = real
    await land.close()
  }
})

test('a busy service is not asked again after the visitor has left', async () => {
  const land = await router((send) => setTimeout(() => send({ result: { status: 429 }, error: null }), 300))
  let here = true
  setTimeout(() => (here = false), 450)
  try {
    await new Agent({ produck: new Produck({ key: `only-${land.port}`, base: land.base, timeoutMs: 4000, waitMs: 400 }) }).check({ need: 'place' }, () => {}, { alive: () => here })
    await new Promise((resolve) => setTimeout(resolve, 900))
    assert.equal(land.seen.execute, 1)
  } finally {
    await land.close()
  }
})

test('the live shape of a Twelve Data rate is read', async () => {
  const { PILOTS } = await import('../lib/pilots.js')
  const facts = { amount: 50000, home: 'INR', spot: { name: 'Tokyo', countryCode: 'JP' } }
  const stamp = Math.floor(Date.now() / 1000) - 600
  const read = PILOTS['twelve-data:get:/exchange_rate'].read
  assert.match(read({ currency_pair: 'INR/JPY', rate: 1.73084, timestamp: stamp }, facts).text, /JPY/)
  assert.equal(read({ currency_pair: 'INR/USD', rate: 1.73084, timestamp: stamp }, facts), null)
})

