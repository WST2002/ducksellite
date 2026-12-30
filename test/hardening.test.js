import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { Agent } from '../lib/agent.js'
import { PILOTS, sentences } from '../lib/pilots.js'
import { Produck } from '../lib/produck.js'
import { world } from '../support/world.js'

const GEO = 'open-meteo-geocoding:get:/v1/search'
const SKY = 'open-meteo:get:/v1/forecast'
const FX = 'frankfurter:get:/rates'
const WIKI = 'wikipedia:get:/page/summary/{title}'
const service = (id, ...routes) => ({ id, name: id, routes: routes.map((route) => ({ id: route })) })
const spotIn = (code) => ({ results: [{ name: 'Somewhere', country: 'Land', country_code: code, latitude: 10, longitude: 10 }] })

async function run(setup, input, options) {
  const land = await world(setup)
  const events = []
  try {
    await new Agent({ produck: new Produck({ key: 'k', base: land.base, timeoutMs: 300 }) }).ask(input, (event) => events.push(event), options)
  } finally {
    await land.close()
  }
  return { events, seen: land.seen, of: (type, job) => events.filter((event) => event.type === type && (!job || event.job === job)) }
}

test('a full stop inside a number or an abbreviation never cuts the start of a text', () => {
  const long = ' It is a very large place with many people living there.'.repeat(8)
  assert.ok(sentences(`Chicago is the most populous city in the U.S. state of Illinois.${long}`, 120).startsWith('Chicago is the most populous city in the U.S. state of Illinois.'))
  assert.ok(sentences(`Tokyo has 14.2 million people.${long}`, 100).startsWith('Tokyo has 14.2 million people.'))
  assert.ok(sentences(`Washington, D.C., formally the District of Columbia, is the capital.${long}`, 130).startsWith('Washington, D.C., formally'))
  assert.ok(sentences(`It covers 603.4 km2.${long}`, 90).startsWith('It covers 603.4 km2.'))
  assert.equal(sentences('Short text', 260), 'Short text')
  assert.ok(sentences('word '.repeat(100), 50).endsWith('…'))
})

test('money never shows a zero, an endless or a mislabelled amount', async () => {
  const setup = (rows, code = 'KW') => ({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('frankfurter', FX)]), routes: { [GEO]: { body: spotIn(code) }, [FX]: { body: rows } } })
  assert.equal((await run(setup([{ base: 'INR', quote: 'KWD', rate: 0.0033 }]), { place: 'Kuwait', jobs: ['money'] })).of('answer', 'money')[0].text, '1,000 INR = 3.3 KWD')
  assert.equal((await run(setup([{ base: 'INR', quote: 'KWD', rate: 0.0033 }]), { place: 'Kuwait', jobs: ['money'], amount: 0.1 })).of('answer', 'money')[0].text, '0.1 INR = 0.00033 KWD')
  assert.equal((await run(setup([{ base: 'INR', quote: 'KWD', rate: 1e300 }]), { place: 'Kuwait', jobs: ['money'], amount: 100000000000 })).of('answer', 'money').length, 0)
  assert.equal((await run(setup([{ base: 'USD', quote: 'KWD', rate: 0.3 }]), { place: 'Kuwait', jobs: ['money'], amount: 500, currency: 'USD' })).of('answer', 'money')[0].text, '500 USD = 150 KWD')
  const unknown = await run(setup([], 'AF'), { place: 'Kabul', jobs: ['money'] })
  assert.equal(unknown.of('nobody', 'money')[0].why, 'I do not know which currency is used there')
  const long = await run(setup([], 'CHN'), { place: 'Somewhere', jobs: ['money'] })
  assert.equal(long.of('nobody', 'money')[0].why, 'I do not know which currency is used there')
})

test('weather drops any daily value that cannot be true and keeps the rest', () => {
  const read = (daily, current = { temperature_2m: 20 }) => PILOTS[SKY].read({ current, daily })
  assert.equal(read({ temperature_2m_max: [9999], temperature_2m_min: [-500], precipitation_probability_max: [500] }).text, '20°C now')
  assert.equal(read({ temperature_2m_max: [5], temperature_2m_min: [30], precipitation_probability_max: [-40] }).text, '20°C now')
  assert.equal(read({ temperature_2m_max: [25], temperature_2m_min: [15], precipitation_probability_max: [40] }).text, '20°C now, 15° to 25° today, 40% chance of rain')
  assert.equal(read({}, { temperature_2m: 20, time: { a: 1 } }).note, null)
})

test('a disambiguation page is not an answer', () => {
  assert.equal(PILOTS[WIKI].read({ type: 'disambiguation', extract: 'Georgia most commonly refers to:' }), null)
  assert.equal(PILOTS[WIKI].read({ type: 'standard', extract: 'Georgia is a country.' }).text, 'Georgia is a country.')
})

test('a malformed service list from Produck costs one service, never the whole answer', async () => {
  for (const bad of [null, 7, 'x', { id: 5 }, { id: 'a', routes: 'abc' }, { id: 'b', routes: { length: 1 } }, { id: 'c', routes: [null] }, { id: 'd', routes: [{ id: 'constructor' }, { id: 'toString' }, { id: '__proto__' }] }]) {
    const { of } = await run({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [bad, service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } }, { place: 'Tokyo', jobs: ['weather'] })
    assert.equal(of('answer', 'weather').length, 1, JSON.stringify(bad))
    assert.equal(of('done').length, 1)
  }
})

test('services without a route and grounded services do not use up the tries', async () => {
  const many = { search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('a'), service('b'), service('c'), service('d'), service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } }
  assert.equal((await run(many, { place: 'Tokyo', jobs: ['weather'] })).of('answer', 'weather')[0].service, 'open-meteo')
  many.search = (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : ['a', 'b', 'c', 'd'].map((id) => service(id, SKY)).concat(service('open-meteo', SKY)))
  assert.equal((await run(many, { place: 'Tokyo', jobs: ['weather'], grounded: ['a', 'b', 'c', 'd'] })).of('answer', 'weather')[0].service, 'open-meteo')
})

test('an empty service list is asked again next time, a full one is not', async () => {
  let turn = 0
  const land = await world({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : (turn += 1) === 1 ? [] : [service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } })
  try {
    const agent = new Agent({ produck: new Produck({ key: 'k', base: land.base }) })
    const answers = []
    for (let ask = 0; ask < 3; ask += 1) await agent.ask({ place: 'Tokyo', jobs: ['weather'] }, (event) => event.type === 'answer' && event.job === 'weather' && answers.push(ask))
    assert.deepEqual(answers, [1, 2])
    assert.equal(turn, 2)
  } finally {
    await land.close()
  }
})

test('every visitor sees only the count of their own requests, and one search serves all', async () => {
  const land = await world({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } })
  try {
    const agent = new Agent({ produck: new Produck({ key: 'k', base: land.base }) })
    const counts = await Promise.all([1, 2, 3, 4, 5].map(() => new Promise((resolve) => agent.ask({ place: 'Tokyo', jobs: ['weather'] }, (event) => event.type === 'done' && resolve(event.requests)))))
    assert.ok(counts.every((count) => count >= 2 && count <= 4), counts.join())
    assert.equal(land.seen.filter((hit) => hit.tool === 'search').length, 2)
  } finally {
    await land.close()
  }
})

test('when the visitor leaves, no further service is flown', async () => {
  let open = true
  const setup = { search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : ['a', 'b', 'c'].map((id) => service(id, SKY))), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: () => { open = false; return { status: 500, body: {} } } } }
  const { seen } = await run(setup, { place: 'Tokyo', jobs: ['weather'] }, { alive: () => open })
  assert.equal(seen.filter((hit) => hit.route_id === SKY).length, 1)
})

const mcp = (lines, env = {}) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, ['mcp.js'], { env: { ...process.env, PRODUCK_API_KEY: 'dummy', ...env } })
    let out = ''
    child.stdout.on('data', (chunk) => (out += chunk))
    child.on('close', (code) => resolve({ code, replies: out.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) }))
    child.stdin.end(`${lines.join('\n')}\n`)
  })

test('the MCP server survives every bad line and answers batches', async () => {
  const { code, replies } = await mcp(['null', '5', '[]', '"text"', '{broken', '{"jsonrpc":"2.0","id":1,"method":"ping"}', '[{"jsonrpc":"2.0","id":10,"method":"ping"},{"jsonrpc":"2.0","id":11,"method":"tools/list"}]', '{"jsonrpc":"2.0","id":2,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}'])
  assert.equal(code, 0)
  assert.deepEqual(replies.filter((reply) => reply.error).map((reply) => reply.error.code), [-32600, -32600, -32600, -32600, -32700])
  assert.deepEqual(replies.filter((reply) => reply.result).map((reply) => reply.id).sort((a, b) => a - b), [1, 2, 10, 11])
  assert.equal(replies.find((reply) => reply.id === 2).result.protocolVersion, '2025-06-18')
})

test('the MCP tool answers through the router and names what it skipped', async () => {
  const land = await world({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('paid'), service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } })
  try {
    const { replies } = await mcp(['{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"ask_place","arguments":{"place":"Tokyo","jobs":["weather"]}}}'], { PRODUCK_MCP_URL: land.base })
    const text = replies[0].result.content[0].text
    assert.match(text, /Weather: 9°C now/)
    assert.match(text, /Skipped paid: no route for this job/)
    assert.equal(replies[0].result.isError, false)
  } finally {
    await land.close()
  }
})

test('what the form sends is used as it is, and anything odd falls back to a safe value', async () => {
  const setup = () => ({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('frankfurter', FX), service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } }, [FX]: (asked) => ({ body: [{ base: asked.query.base, quote: 'JPY', rate: 2 }] }) } })
  const text = async (input) => (await run(setup(), input)).of('answer', 'money')[0].text
  assert.equal(await text({ place: 'Tokyo', jobs: ['money'], amount: 250, currency: 'EUR' }), '250 EUR = 500 JPY')
  for (const amount of ['500', -5, 0, NaN, Infinity, 1e13, null, {}]) assert.equal(await text({ place: 'Tokyo', jobs: ['money'], amount }), '1,000 INR = 2,000 JPY', String(amount))
  for (const currency of ['XXX', 'usd', 5, null, ['USD']]) assert.equal(await text({ place: 'Tokyo', jobs: ['money'], currency }), '1,000 INR = 2,000 JPY', String(currency))
  const jobs = async (asked) => (await run(setup(), { place: 'Tokyo', jobs: asked })).of('found').map((event) => event.job).filter((job) => job !== 'place').sort().join()
  assert.equal(await jobs(['weather', 'weather', 'nonsense', 7, null]), 'weather')
  assert.equal(await jobs('weather'), 'about,money,weather')
  assert.equal(await jobs([]), 'about,money,weather')
  const tidy = await run(setup(), { place: '  To\u200bkyo\n\t ', jobs: ['weather'] })
  assert.equal(tidy.seen.find((hit) => hit.route_id === GEO).query.name, 'To kyo')
  assert.match((await run(setup(), { place: 'x'.repeat(61) })).of('stopped')[0].why, /place under 60/)
})

test('the same service listed many times is flown once', async () => {
  const setup = { search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [1, 2, 3, 4, 5].map(() => service('bad', SKY)).concat(service('good', 'frankfurter:get:/rates'))), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { status: 500, body: {} } } }
  const { of } = await run(setup, { place: 'Tokyo', jobs: ['weather'] })
  assert.equal(of('try', 'weather').filter((event) => event.service === 'bad').length, 1)
})

test('a list in which no service has a route is asked again next time', async () => {
  let turn = 0
  const land = await world({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : (turn += 1) === 1 ? [service('open-meteo')] : [service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } })
  try {
    const agent = new Agent({ produck: new Produck({ key: 'k', base: land.base }) })
    const answers = []
    for (let ask = 0; ask < 3; ask += 1) await agent.ask({ place: 'Tokyo', jobs: ['weather'] }, (event) => event.type === 'answer' && event.job === 'weather' && answers.push(ask))
    assert.deepEqual(answers, [1, 2])
  } finally {
    await land.close()
  }
})

test('numbers are shown the way a person reads them', () => {
  const sky = (current, daily) => PILOTS[SKY].read({ current, daily })
  assert.equal(sky({ temperature_2m: 9.400000000000001 }).text, '9.4°C now')
  assert.equal(sky({ temperature_2m: -0.01 }).text, '0°C now')
  assert.equal(sky({ temperature_2m: 5 }, { temperature_2m_max: [1e-7], temperature_2m_min: [-1e-7], precipitation_probability_max: [33.33333] }).text, '5°C now, 0° to 0° today, 33% chance of rain')
  assert.equal(sky({ temperature_2m: 5, time: '2026-12-31T25:99' }).note, null)
  const facts = { home: 'USD', amount: 5, spot: { countryCode: 'JP' } }
  const fx = (row) => PILOTS[FX].read([{ base: 'USD', quote: 'JPY', ...row }], facts)
  assert.equal(fx({ rate: 1e-320 }), null)
  assert.equal(fx({ rate: 150, date: '9999-99-99' }).note, null)
  assert.equal(fx({ rate: 150, date: '2026-12-30' }).note, 'Rate of 2026-12-30')
})

test('lists stay short, agree with their count and carry no hidden characters', () => {
  const gleif = (total, names) => PILOTS['gleif:get:/lei-records'].read({ meta: { pagination: { total } }, data: names.map((name) => ({ attributes: { entity: { legalName: { name } } } })) })
  assert.equal(gleif(1, ['Solo Ltd', 'B', 'C', 'D', 'E', 'F']).text, '1 registered company matches, for example Solo Ltd')
  assert.equal(gleif(1.5, ['A']), null)
  assert.ok(gleif(5000, Array.from({ length: 5000 }, (_, at) => `Company ${at}`)).text.length < 120)
  assert.equal(gleif(2, ['A\u0000B\u202eC\nD', 'E']).text, '2 registered companies match, for example A B C D; E')
  const hub = PILOTS['github:get:/search/repositories'].read({ total_count: 20000, items: Array.from({ length: 20000 }, (_, at) => ({ full_name: `o/r${at}` })) })
  assert.equal(hub.text, '20,000 open source projects, for example o/r0; o/r1; o/r2')
  assert.equal(PILOTS['openalex:get:/works'].read({ meta: { count: 1 }, results: [{ title: 'One' }, { title: 'Two' }] }).text, '1 research paper mentions it, for example One')
  assert.equal(PILOTS[WIKI].read({ type: 'standard', extract: 'Springs may refer to:' }), null)
  assert.equal(PILOTS[WIKI].read({ type: 'Disambiguation', extract: 'Georgia is a name.' }), null)
  const place = PILOTS[GEO].read({ results: [{ name: 'Springfield', admin1: 'Illinois', country: 'United States', country_code: 'US', latitude: 39.8, longitude: -89.64 }] })
  assert.equal(place.text, 'Springfield, Illinois, United States')
  assert.equal(place.note, '39.8°N, 89.6°W')
})

test('a router that cannot be reached is said in plain words', async () => {
  const events = []
  await new Agent({ produck: new Produck({ key: 'k', base: 'http://127.0.0.1:9/mcp', timeoutMs: 300 }) }).ask({ place: 'Tokyo' }, (event) => events.push(event))
  assert.equal(events.find((event) => event.type === 'nobody').why, 'Produck could not be reached')
})

test('the MCP tool does not call a correct reply an error, and does not run a call nobody waits for', async () => {
  const land = await world({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('frankfurter', FX)]), routes: { [GEO]: { body: spotIn('IN') } } })
  try {
    const call = (id) => JSON.stringify({ jsonrpc: '2.0', ...id, method: 'tools/call', params: { name: 'ask_place', arguments: { place: 'Delhi', jobs: ['money'] } } })
    const { replies } = await mcp([call({}), call({ id: 1 }), '[]'], { PRODUCK_MCP_URL: land.base })
    const made = replies.find((reply) => reply.id === 1).result
    assert.equal(made.isError, false)
    assert.match(made.content[0].text, /Location: Somewhere, Land/)
    assert.match(made.content[0].text, /Money: It uses INR, the same currency you chose/)
    assert.equal(replies.filter((reply) => reply.error?.code === -32600).length, 1)
    assert.equal(land.seen.filter((hit) => hit.tool === 'search').length, 1)
  } finally {
    await land.close()
  }
})
