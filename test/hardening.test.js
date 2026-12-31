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
    await new Agent({ produck: new Produck({ key: 'k', base: land.base, timeoutMs: 2000 }) }).ask(input, (event) => events.push(event), options)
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
  assert.equal(unknown.of('nobody', 'money')[0].why, 'The currency used there is not known')
  const long = await run(setup([], 'CHN'), { place: 'Somewhere', jobs: ['money'] })
  assert.equal(long.of('nobody', 'money')[0].why, 'The currency used there is not known')
})

test('weather drops any daily value that cannot be true and keeps the rest', () => {
  const read = (daily, current = { temperature_2m: 20 }) => PILOTS[SKY].read({ current, daily })
  assert.equal(read({ temperature_2m_max: [9999], temperature_2m_min: [-500], precipitation_probability_max: [500] }).text, '20°C now')
  assert.equal(read({ temperature_2m_max: [5], temperature_2m_min: [30], precipitation_probability_max: [-40] }).text, '20°C now')
  assert.equal(read({ temperature_2m_max: [25], temperature_2m_min: [15], precipitation_probability_max: [40] }).text, '20°C now, 15° to 25° today, 40% chance of rain')
  assert.equal(read({}, { temperature_2m: 20, time: { a: 1 } }).note, null)
})

test('a disambiguation page is not an answer', () => {
  const asked = { place: 'Georgia', spot: { name: 'Georgia' } }
  assert.equal(PILOTS[WIKI].read({ type: 'disambiguation', title: 'Georgia', extract: 'Georgia most commonly refers to:' }, asked), null)
  assert.equal(PILOTS[WIKI].read({ type: 'standard', title: 'Georgia (country)', extract: 'Georgia is a country.' }, asked).text, 'Georgia is a country.')
  assert.equal(PILOTS[WIKI].read({ type: 'standard', title: 'Georgia', extract: 'Georgia may refer to: Georgia (country), Georgia (U.S. state)' }, asked), null)
  assert.equal(PILOTS[WIKI].read({ type: 'standard', title: 'Banana', extract: 'A banana is a fruit.' }, asked), null)
  assert.equal(PILOTS[WIKI].read({ type: 'standard', title: 'Georgia', extract: '<b>Georgia</b> is a <i>country</i>.' }, asked).text, 'Georgia is a country .')
  assert.equal(PILOTS[WIKI].read({ title: 'Reykjavík', extract: 'Reykjavík is a city.' }, { spot: { name: 'Reykjavik' } }).text, 'Reykjavík is a city.')
  assert.equal(PILOTS[WIKI].fill({ spot: { name: 'x/../y?z#w' } }), null)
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
    assert.match(text, /^Weather: 9°C now.*\[answered by open-meteo in \d+ ms\] Before that: Skipped: paid \(Ducksellite cannot fly it yet\)\.$/m)
    assert.equal(replies[0].result.isError, false)
  } finally {
    await land.close()
  }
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
  assert.equal(sky({ temperature_2m: 5, time: `${new Date().toISOString().slice(0, 10)}T25:99` }).note, null)
  assert.equal(sky({ temperature_2m: 5, time: '2019-06-01T03:00' }), null)
  assert.equal(sky({ temperature_2m: 5, time: `${new Date().toISOString().slice(0, 10)}T03:00` }).note, 'As of 03:00 local time')
  assert.equal(sky({ temperature_2m: 60 }, { temperature_2m_max: [10], temperature_2m_min: [-5] }).text, '60°C now')
  const facts = { home: 'USD', amount: 5, spot: { countryCode: 'JP' } }
  const fx = (row) => PILOTS[FX].read([{ base: 'USD', quote: 'JPY', ...row }], facts)
  assert.equal(fx({ rate: 1e-320 }), null)
  assert.equal(fx({ rate: 150, date: '9999-99-99' }), null)
  assert.equal(fx({ rate: 150 }).note, null)
  const today = new Date().toISOString().slice(0, 10)
  assert.equal(fx({ rate: 150, date: today }).note, `Rate on ${today}`)
})

test('lists stay short, agree with their count and carry no hidden characters', () => {
  const gleif = (total, names) => PILOTS['gleif:get:/lei-records'].read({ meta: { pagination: { total } }, data: names.map((name) => ({ attributes: { entity: { legalName: { name } } } })) })
  assert.equal(gleif(1, ['Solo Ltd', 'B', 'C', 'D', 'E', 'F']).text, '1 registered company has this name in its records, for example Solo Ltd')
  assert.equal(gleif(1.5, ['A']), null)
  assert.ok(gleif(5000, Array.from({ length: 5000 }, (_, at) => `Company ${at}`)).text.length < 120)
  assert.equal(gleif(2, ['A\u0000B\u202eC\nD', 'E']).text, '2 registered companies have this name in their records, for example A B C D; E')
  const hub = PILOTS['github:get:/search/repositories'].read({ total_count: 20000, items: Array.from({ length: 20000 }, (_, at) => ({ full_name: `o/r${at}` })) })
  assert.equal(hub.text, '20,000 open source projects use this name, for example o/r0; o/r1; o/r2')
  assert.equal(PILOTS['openalex:get:/works'].read({ meta: { count: 1 }, results: [{ title: 'One' }, { title: 'Two' }] }).text, '1 research paper mentions this name, for example One')
  assert.equal(gleif(0, ['Ghost Ltd']), null)
  assert.equal(PILOTS[WIKI].read({ type: 'Disambiguation', title: 'Georgia', extract: 'Georgia is a name.' }, { spot: { name: 'Georgia' } }), null)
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
    assert.match(made.content[0].text, /Money: Somewhere uses INR, the currency you chose/)
    assert.equal(replies.filter((reply) => reply.error?.code === -32600).length, 1)
    assert.equal(land.seen.filter((hit) => hit.tool === 'search').length, 1)
    assert.equal(land.seen.filter((hit) => hit.tool === 'execute').length, 1)
  } finally {
    await land.close()
  }
})

const SETUP = () => ({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('frankfurter', FX), service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } }, [FX]: (asked) => ({ body: [{ base: asked.query.base, quote: 'JPY', rate: 2 }] }) } })

test('what is sent is used as it is, and anything that is not valid is refused in plain words', async () => {
  const text = async (input) => (await run(SETUP(), input)).of('answer', 'money')[0].text
  assert.equal(await text({ place: 'Tokyo', jobs: ['money'], amount: 250, currency: 'EUR' }), '250 EUR = 500 JPY')
  assert.equal(await text({ place: 'Tokyo', jobs: ['money'] }), '1,000 INR = 2,000 JPY')
  const stopped = async (input) => { const made = await run(SETUP(), { place: 'Tokyo', ...input }); assert.equal(made.seen.length, 0); return made.of('stopped')[0].why }
  for (const amount of ['500', -5, 0, NaN, Infinity, 1e13, 5e-324, {}]) assert.match(await stopped({ amount }), /budget must be a number/, String(amount))
  for (const currency of ['XXX', 'usd', 5, ['USD']]) assert.match(await stopped({ currency }), /currency must be one of: INR, USD/, String(currency))
  for (const jobs of [[], ['wether'], 'money', [7, {}], ['constructor']]) assert.match(await stopped({ jobs }), /Choose at least one of: weather, money/, JSON.stringify(jobs))
  assert.match((await run(SETUP(), { place: 'x'.repeat(61) })).of('stopped')[0].why, /60 characters or fewer/)
  assert.equal((await run(SETUP(), { place: '🦆'.repeat(60), jobs: ['weather'] })).of('stopped').length, 0)
  const tidy = await run(SETUP(), { place: '  To\u200bkyo\n\t ', jobs: ['weather'] })
  assert.equal(tidy.seen.find((hit) => hit.route_id === GEO).query.name, 'To kyo')
  const jobs = (await run(SETUP(), { place: 'Tokyo', jobs: ['weather', 'weather', 'nonsense'] })).of('found').map((event) => event.job).join()
  assert.equal(jobs, 'place,weather')
})

test('a job flies only its own kind of route, whatever Produck ranks for it', async () => {
  const mixed = { search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('geo', GEO), service('wikipedia', WIKI), service('frankfurter', FX), service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } }, [WIKI]: { body: { title: 'Somewhere', extract: 'Somewhere is a place.' } } } }
  const { of, seen } = await run(mixed, { place: 'Tokyo', jobs: ['weather', 'research', 'companies'] })
  assert.equal(of('answer', 'weather')[0].service, 'open-meteo')
  assert.equal(of('answer', 'research').length + of('answer', 'companies').length, 0)
  assert.equal(of('nobody', 'research').length, 1)
  assert.deepEqual(seen.filter((hit) => hit.tool === 'execute').map((hit) => hit.route_id), [GEO, SKY])
})

test('no more than four services are flown for one job', async () => {
  const TWELVE = 'twelve-data:get:/exchange_rate'
  const setup = { search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => service(id, TWELVE))), routes: { [GEO]: { body: spotIn('JP') }, [TWELVE]: { status: 500, body: {} } } }
  const { of, seen } = await run(setup, { place: 'Tokyo', jobs: ['money'] })
  assert.equal(of('try', 'money').length, 4)
  assert.equal(seen.filter((hit) => hit.route_id === TWELVE).length, 4)
  assert.equal(of('nobody', 'money').length, 1)
})

test('a service whose routes could not be read is named so, and the list is asked again', async () => {
  let turn = 0
  const land = await world({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : (turn += 1) === 1 ? [{ id: 'open-meteo', name: 'Open-Meteo', unread: true, routes: [] }, service('other')] : [service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } })
  try {
    const agent = new Agent({ produck: new Produck({ key: 'k', base: land.base }) })
    const events = []
    await agent.ask({ place: 'Tokyo', jobs: ['weather'] }, (event) => events.push(event))
    assert.equal(events.find((event) => event.type === 'skip').why, 'its routes could not be read')
    await agent.ask({ place: 'Tokyo', jobs: ['weather'] }, (event) => events.push(event))
    assert.equal(events.filter((event) => event.type === 'answer' && event.job === 'weather').length, 1)
  } finally {
    await land.close()
  }
})

test('when the visitor leaves while the place is looked up, no job is started', async () => {
  let open = true
  const setup = SETUP()
  setup.routes[GEO] = () => { open = false; return { body: spotIn('JP') } }
  const { seen } = await run(setup, { place: 'Tokyo', jobs: ['weather', 'money'] }, { alive: () => open })
  assert.equal(seen.length, 2)
})

test('money knows the currency of the places people travel to', async () => {
  const { currencyOf } = await import('../lib/money.js')
  for (const [code, currency] of [['BG', 'EUR'], ['KH', 'KHR'], ['CU', 'CUP'], ['FJ', 'FJD'], ['SN', 'XOF'], ['MO', 'MOP'], ['UY', 'UYU'], ['jp', 'JPY']]) assert.equal(currencyOf(code), currency)
  for (const code of ['ZZ', 'constructor', '__proto__', null, undefined, 5]) assert.equal(currencyOf(code), null)
})

// A bare server that answers the router's address in any way a test needs.
async function raw(handler) {
  const { default: http } = await import('node:http')
  const hits = []
  const server = http.createServer((request, response) => { hits.push(request.headers); request.resume().on('end', () => handler(response, hits.length)) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const produck = new Produck({ key: 'the-key', base: `http://127.0.0.1:${server.address().port}`, timeoutMs: 400, waitMs: 5 })
  return { hits, produck, close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve) }) }
}
const good = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: { result: [], error: null } } })

test('the router is asked once more when it is busy or broken, and only once', async () => {
  for (const status of [429, 500, 503]) {
    const flaky = await raw((response, turn) => (turn === 1 ? response.writeHead(status).end('<html>down</html>') : response.writeHead(200, { 'content-type': 'application/json' }).end(good)))
    assert.deepEqual(await flaky.produck.discover('x'), [])
    assert.equal(flaky.hits.length, 2)
    await flaky.close()
  }
  const dead = await raw((response) => response.writeHead(500).end('no'))
  await assert.rejects(dead.produck.discover('x'), /Produck answered with error 500/)
  assert.equal(dead.hits.length, 2)
  await dead.close()
})

test('a wrong key is explained, never retried, and the key travels only in its header', async () => {
  const locked = await raw((response) => response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"invalid_api_key"}'))
  await assert.rejects(locked.produck.discover('x'), /did not accept the API key \(check PRODUCK_API_KEY\)/)
  assert.equal(locked.hits.length, 1)
  assert.equal(locked.hits[0].authorization, 'Bearer the-key')
  await locked.close()
  const land = await world(SETUP())
  try {
    const events = []
    await new Agent({ produck: new Produck({ key: 'has space', base: land.base }) }).ask({ place: 'Tokyo' }, (event) => events.push(event))
    assert.match(events.find((event) => event.type === 'nobody').why, /check PRODUCK_API_KEY/)
  } finally {
    await land.close()
  }
})

test('an event-stream reply is read, an inner error text never reaches the visitor, and a huge reply is dropped', async () => {
  const stream = await raw((response) => response.writeHead(200, { 'content-type': 'text/event-stream' }).end(`event: message\ndata: ${good}\n\n`))
  assert.deepEqual(await stream.produck.discover('x'), [])
  await stream.close()
  const leaky = await raw((response) => response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'Internal: key SECRET rejected at /srv/app/router.js:88' } })))
  await assert.rejects(leaky.produck.discover('x'), (error) => error.message === 'Produck refused the request')
  await leaky.close()
  const flood = await raw((response) => { response.writeHead(200, { 'content-type': 'application/json' }); const piece = 'x'.repeat(65536); const pour = () => { while (response.write(piece)); response.once('drain', pour) }; pour() })
  await assert.rejects(flood.produck.discover('x'), /too large|in time/)
  await flood.close()
  const slow = await raw(() => {})
  await assert.rejects(slow.produck.tool('search', 'x'), /did not answer in time/)
  assert.equal(slow.hits.length, 1)
  await slow.close()
})

test('a service that says it is busy is asked once more, a broken one is not', async () => {
  let turn = 0
  const busy = { search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: () => ((turn += 1) === 1 ? { status: 429, body: {} } : { body: { current: { temperature_2m: 9 } } }) } }
  assert.equal((await run(busy, { place: 'Tokyo', jobs: ['weather'] })).of('answer', 'weather').length, 1)
  let hits = 0
  busy.routes[SKY] = () => { hits += 1; return { status: 500, body: {} } }
  assert.equal((await run(busy, { place: 'Tokyo', jobs: ['weather'] })).of('fail', 'weather')[0].why, 'error 500')
  assert.equal(hits, 1)
})

const server = (env, work) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, PRODUCK_API_KEY: 'dummy', HOST: '127.0.0.1', ...env } })
    let out = ''
    child.stderr.on('data', (chunk) => (out += chunk))
    child.stdout.on('data', async (chunk) => {
      out += chunk
      if (!/in orbit/.test(out) || !work) return
      const todo = work
      work = null
      try { await todo() } catch (error) { reject(error) }
      child.kill()
    })
    child.on('close', (code) => resolve({ code, out }))
  })

test('the page server gives only its own files, by GET, and says why it cannot start', async () => {
  const port = 20000 + Math.floor(Math.random() * 20000)
  const at = `http://127.0.0.1:${port}`
  await server({ PORT: String(port) }, async () => {
    const home = await fetch(at)
    assert.equal(home.status, 200)
    assert.match(home.headers.get('content-type'), /text\/html/)
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff')
    for (const path of ['/..%2fpackage.json', '/..%2fLICENSE', '/..%2f.gitignore', '/..%2f..%2fpackage.json', '/%2e%2e/server.js', '/../.env', '/nothing.js', '/data']) assert.ok([403, 404].includes((await fetch(at + path)).status), path)
    assert.equal((await fetch(at, { method: 'POST' })).status, 405)
    assert.equal((await fetch(`${at}/api/askX`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 405)
    assert.equal((await fetch(`${at}/api/ask?x=1`)).status, 405)
    const busy = await server({ PORT: String(port) })
    assert.equal(busy.code, 1)
    assert.match(busy.out, new RegExp(`Port ${port} is in use`))
    assert.doesNotMatch(busy.out, /at Server|node:net/)
  })
  const bad = await server({ PORT: 'abc' })
  assert.equal(bad.code, 1)
  assert.match(bad.out, /PORT must be a number/)
})

test('the MCP tool refuses fields it does not know and values that are not valid, and says which', async () => {
  const call = (id, args) => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'ask_place', arguments: args } })
  const { replies } = await mcp([call(1, { place: 'Tokyo', amount: '500' }), call(2, { place: 'Tokyo', currency: 'usd' }), call(3, { place: 'Tokyo', jobs: ['wether'] }), call(4, { place: 'Tokyo', jobs: 'money' }), call(5, { place: 'Tokyo', question: 'x' }), call(6, {}), call(7, null)], { PRODUCK_MCP_URL: 'http://127.0.0.1:9' })
  const text = (id) => { const made = replies.find((reply) => reply.id === id).result; assert.equal(made.isError, true); return made.content[0].text }
  assert.match(text(1), /budget must be a number/)
  assert.match(text(2), /currency must be one of/)
  assert.match(text(3), /Choose at least one of/)
  assert.match(text(4), /jobs must be a list/)
  assert.match(text(5), /Unknown field: question/)
  assert.match(text(6), /Name a place/)
  assert.match(text(7), /Name a place/)
})

test('the search code really runs inside the router and asks it the way the router expects', async () => {
  const land = await world({ search: () => [{ id: 'open-meteo', name: 'Open-Meteo Forecast', routes: [{ id: SKY }, { id: 'open-meteo:get:/v1/archive' }] }, { id: 'broken', name: 'Broken', unread: true, routes: [] }] })
  try {
    const listed = await new Produck({ key: 'k', base: land.base }).discover('weather forecast for a latitude and longitude')
    assert.deepEqual(listed, [{ id: 'open-meteo', name: 'Open-Meteo Forecast', unread: false, routes: [{ id: SKY }, { id: 'open-meteo:get:/v1/archive' }] }, { id: 'broken', name: 'Broken', unread: true, routes: [] }])
    const made = await new Produck({ key: 'k', base: land.base }).call('x:get:/y/{id}', { path: { id: '7' }, query: { q: 'a' }, body: { b: 1 } })
    assert.equal(made.status, 404)
    assert.deepEqual(Object.keys(land.seen.at(-1)).sort(), ['body', 'code', 'path_params', 'query', 'route_id', 'tool'])
  } finally {
    await land.close()
  }
})

test('a search that failed is asked again at once, and a good list only after ten minutes', async () => {
  let down = true
  let clock = 1_000_000
  const land = await world({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : down ? 'DOWN' : [service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } })
  try {
    const agent = new Agent({ produck: new Produck({ key: 'k', base: land.base }), now: () => clock })
    const ask = async () => { const events = []; await agent.ask({ place: 'Tokyo', jobs: ['weather'] }, (event) => events.push(event)); return events }
    assert.equal((await ask()).find((event) => event.type === 'nobody').why, 'Produck could not list the services for this job')
    down = false
    assert.equal((await ask()).filter((event) => event.type === 'answer' && event.job === 'weather').length, 1)
    const searches = () => land.seen.filter((hit) => hit.tool === 'search').length
    const first = searches()
    clock += 9 * 60 * 1000
    await ask()
    assert.equal(searches(), first)
    clock += 2 * 60 * 1000
    await ask()
    assert.equal(searches(), first + 2)
  } finally {
    await land.close()
  }
})

test('a question has one deadline: what is not back by then is said to have run out of time', async () => {
  let clock = 0
  const setup = SETUP()
  setup.routes[GEO] = () => { clock += 50_000; return { body: spotIn('JP') } }
  const land = await world(setup)
  try {
    const events = []
    await new Agent({ produck: new Produck({ key: 'k', base: land.base }), now: () => clock }).ask({ place: 'Tokyo', jobs: ['weather', 'money'] }, (event) => events.push(event))
    assert.deepEqual(events.filter((event) => event.type === 'nobody').map((event) => event.why), ['Ran out of time', 'Ran out of time'])
    assert.equal(land.seen.filter((hit) => hit.tool === 'execute').length, 1)
    assert.equal(events.at(-1).type, 'done')
  } finally {
    await land.close()
  }
})

test('the count of calls is every request that was sent, and a failure card says who was tried and why', async () => {
  let turn = 0
  const TWELVE = 'twelve-data:get:/exchange_rate'
  const setup = { search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('twelve-data', TWELVE), service('frankfurter', FX)]), routes: { [GEO]: { body: spotIn('JP') }, [TWELVE]: { refused: 'out_of_credits' }, [FX]: () => ({ status: (turn += 1) && 429, body: {} }) } }
  const land = await world(setup)
  try {
    const events = []
    await new Agent({ produck: new Produck({ key: 'k', base: land.base, waitMs: 5 }) }).ask({ place: 'Tokyo', jobs: ['money'] }, (event) => events.push(event))
    assert.deepEqual(events.find((event) => event.type === 'nobody').tried, ['twelve-data: out of credits', 'frankfurter: too busy right now'])
    assert.equal(turn, 2)
    assert.equal(events.at(-1).requests, land.seen.length)
    assert.equal(events.at(-1).requests, 6)
  } finally {
    await land.close()
  }
})

test('an execute is never sent twice when the router broke after taking it, a search is', async () => {
  for (const [tool, sends] of [['execute', 1], ['search', 2]]) {
    const broken = await raw((response) => response.writeHead(502).end('bad gateway'))
    if (tool === 'execute') assert.equal((await broken.produck.call('a:get:/b')).ok, false)
    else await assert.rejects(broken.produck.discover('x'))
    assert.equal(broken.hits.length, sends, tool)
    await broken.close()
  }
  const busy = await raw((response) => response.writeHead(429).end())
  await busy.produck.call('a:get:/b')
  assert.equal(busy.hits.length, 2)
  await busy.close()
})

test('every bound of every check holds at its edge', () => {
  const place = (latitude, longitude) => PILOTS[GEO].read({ results: [{ name: 'X', country: 'Y', country_code: 'JP', latitude, longitude }] })
  for (const [lat, lon, ok] of [[90, 180, true], [-90, -180, true], [90.1, 0, false], [0, 180.1, false], [-90.1, 0, false], [0, -180.1, false]]) assert.equal(Boolean(place(lat, lon)), ok, `${lat},${lon}`)
  assert.equal(PILOTS[GEO].read({ results: [{ name: 'X', admin1: 'X', country: 'X', latitude: 1, longitude: 1 }] }).text, 'X')
  const sky = (now) => PILOTS[SKY].read({ current: { temperature_2m: now } })
  for (const [now, ok] of [[65, true], [-95, true], [65.1, false], [-95.1, false]]) assert.equal(Boolean(sky(now)), ok, String(now))
  const tips = (max, min, rain) => PILOTS[SKY].read({ current: { temperature_2m: (max + min) / 2 }, daily: { temperature_2m_max: [max, max + 1], temperature_2m_min: [min, min + 1], precipitation_probability_max: [rain] } }).note
  assert.equal(tips(20, 10, 49), 'Tomorrow 11° to 21°')
  assert.equal(tips(20, 9.9, 50), 'Tomorrow 10.9° to 21° · Tip: carry an umbrella, pack a warm jacket')
  assert.equal(tips(30.1, 25, 0), 'Tomorrow 26° to 31.1° · Tip: wear light clothes')
  assert.equal(tips(30, 25, 0), 'Tomorrow 26° to 31°')
  const facts = { home: 'USD', amount: 1, spot: { countryCode: 'JP' } }
  const rate = (value) => Boolean(PILOTS[FX].read([{ base: 'USD', quote: 'JPY', rate: value }], facts))
  for (const [value, ok] of [[1e-7, true], [9e-8, false], [1e7, true], [1.1e7, false], [0, false], ['150', false]]) assert.equal(rate(value), ok, String(value))
  for (const route of ['gleif:get:/lei-records', 'openalex:get:/works', 'github:get:/search/repositories']) for (const junk of [{}, null, [], 'x', { meta: {} }, { total_count: '5' }, { meta: { count: -1 } }]) assert.equal(PILOTS[route].read(junk), null, `${route} ${JSON.stringify(junk)}`)
  assert.equal(PILOTS['openalex:get:/works'].read({ meta: { count: 3 }, results: [{ title: `${'word '.repeat(30)}end` }] }).text.endsWith('…'), true)
})

test('each job asks Produck for its own goal and flies its own route', async () => {
  const { JOBS, FIND_PLACE } = await import('../lib/jobs.js')
  const all = [FIND_PLACE, ...JOBS]
  assert.equal(new Set(all.map((job) => job.goal)).size, 7)
  for (const job of all) for (const route of job.routes) assert.ok(Object.hasOwn(PILOTS, route), route)
  assert.deepEqual(Object.keys(PILOTS).sort(), all.flatMap((job) => job.routes).sort())
  const asked = []
  const { of } = await run({ search: (goal) => { asked.push(goal); return [] } }, { place: 'Tokyo', jobs: ['weather'] })
  assert.deepEqual(asked, [FIND_PLACE.goal])
  assert.equal(of('nobody', 'place')[0].why, 'The place could not be looked up right now')
})

test('the MCP reply keeps one order and puts each failure on the line of its own part', async () => {
  const FX = 'frankfurter:get:/rates'
  const land = await world({
    search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : goal.includes('weather') ? [service('broken', SKY)] : goal.includes('currenc') || goal.includes('money') || goal.includes('exchange') ? [service('other'), service('frankfurter', FX)] : []),
    routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { status: 503 }, [FX]: { body: [{ base: 'INR', quote: 'JPY', rate: 1.7, date: new Date().toISOString().slice(0, 10) }] } }
  })
  try {
    const { replies } = await mcp(['{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"ask_place","arguments":{"place":"Tokyo","jobs":["research","money","weather"]}}}'], { PRODUCK_MCP_URL: land.base })
    const lines = replies[0].result.content[0].text.split('\n')
    assert.deepEqual(lines.map((line) => line.split(':')[0]), ['Location', 'Unanswered (Weather)', 'Money', 'Unanswered (Research)'])
    assert.equal(lines[1], 'Unanswered (Weather): No service could answer this right now. Failed: broken (error 503).')
    assert.ok(lines[2].startsWith(`Money: 1,000 INR = 1,700 JPY (Rate on ${new Date().toISOString().slice(0, 10)}) [answered by frankfurter in `))
    assert.match(lines[2], /^Money: 1,000 INR = 1,700 JPY .*Before that: Skipped: other \(Ducksellite cannot fly it yet\)\.$/)
    assert.equal(lines[3], 'Unanswered (Research): Produck lists no service for this.')
    assert.equal(replies[0].result.isError, false)
  } finally {
    await land.close()
  }
})
