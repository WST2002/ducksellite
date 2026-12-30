import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { Agent } from '../lib/agent.js'
import { amountIn, homeIn, jobsFor, placesIn } from '../lib/jobs.js'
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
    await new Agent({ produck: new Produck({ key: 'k', base: land.base, timeoutMs: 300 }) }).ask(typeof input === 'string' ? { question: input } : input, (event) => events.push(event), options)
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

test('the place is found however the question is written', () => {
  const first = (question) => placesIn(question)[0]
  for (const [question, place] of [
    ['weather in tokyo', 'tokyo'], ['Tokyo weather', 'Tokyo'], ['In Tokyo, will it rain?', 'Tokyo'], ['weather in the Hague', 'Hague'], ['weather in 東京', '東京'], ['weather in दिल्ली', 'दिल्ली'],
    ['Will it rain in Tokyo in December?', 'Tokyo'], ['weather in Tokyo for Me', 'Tokyo'], ['weather in Tokyo on Monday for Dad', 'Tokyo'], ['weather in Tokyo.', 'Tokyo'],
    ['weather in Rio de Janeiro', 'Rio de Janeiro'], ["money in Côte d'Ivoire", "Côte d'Ivoire"], ['weather in New York City Right Now Please', 'New York City'], ['What is 50,000 worth in Tokyo, and will it rain?', 'Tokyo'],
    ['Tell me about Reykjavik and its weather', 'Reykjavik'], ['Companies and research in Zurich', 'Zurich'], ['hotels in Paris', 'Paris']
  ]) assert.equal(first(question), place, question)
  assert.deepEqual(placesIn('what is the weather'), [])
  assert.deepEqual(placesIn('will it rain tomorrow?'), [])
  assert.ok(placesIn('a '.repeat(90) + 'in Tokyo and Paris and Rome and Oslo and Lima').length <= 3)
})

test('only whole words start a job', () => {
  const jobs = (question) => jobsFor(question).map((job) => job.id).join()
  assert.equal(jobs('Tell me about Ukraine'), 'about')
  assert.equal(jobs('Tell me about Bahrain'), 'about')
  assert.equal(jobs('weather in Costa Rica'), 'weather')
  assert.equal(jobs('Tell me about Europe'), 'about')
  assert.equal(jobs('confirm facts about Rome'), 'about')
  assert.equal(jobs('weather in Tokyo in 2027'), 'weather')
  assert.equal(jobs('photos of Rome'), 'weather,money,about')
  assert.equal(jobs('what is 50k worth in Oslo'), 'money')
  assert.equal(jobs('$500 in Tokyo'), 'money')
})

test('the amount and its currency are read the way a person writes them', () => {
  for (const [question, amount] of [['50,000 in Tokyo', 50000], ['50k in Tokyo', 50000], ['5 lakh in Tokyo', 500000], ['2 crore', 20000000], ['5 million yen', 5000000], ['50 000 rupees', 50000], ['2 nights with 50000', 50000], ['Rs 300 for 2 nights in 2027', 300], ['weather in Tokyo', null], ['0 in Tokyo', null], ['Area 51', 51], ['1.5 lakh', 150000]])
    assert.equal(amountIn(question), amount, question)
  assert.equal(homeIn('$500 in Tokyo', 'INR'), 'USD')
  assert.equal(homeIn('500 euros in Tokyo', 'INR'), 'EUR')
  assert.equal(homeIn('£20 in Oslo', 'INR'), 'GBP')
  assert.equal(homeIn('what is 500 worth in Tokyo', 'INR'), 'INR')
})

test('money never shows a zero, an endless or a mislabelled amount', async () => {
  const setup = (rows, code = 'KW') => ({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('frankfurter', FX)]), routes: { [GEO]: { body: spotIn(code) }, [FX]: { body: rows } } })
  assert.equal((await run(setup([{ base: 'INR', quote: 'KWD', rate: 0.0033 }]), 'money in Kuwait')).of('answer', 'money')[0].text, '1,000 INR = 3.3 KWD')
  assert.equal((await run(setup([{ base: 'INR', quote: 'KWD', rate: 0.0033 }]), '0.1 rupees in Kuwait')).of('answer', 'money')[0].text, '0.1 INR = 0.00033 KWD')
  assert.equal((await run(setup([{ base: 'INR', quote: 'KWD', rate: 1e300 }]), '100000000000 rupees in Kuwait')).of('answer', 'money').length, 0)
  assert.equal((await run(setup([{ base: 'USD', quote: 'KWD', rate: 0.3 }]), '$500 in Kuwait')).of('answer', 'money')[0].text, '500 USD = 150 KWD')
  const unknown = await run(setup([], 'AF'), 'money in Kabul')
  assert.equal(unknown.of('nobody', 'money')[0].why, 'I do not know which currency is used there')
  const long = await run(setup([], 'CHN'), 'money in Somewhere')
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
    const { of } = await run({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [bad, service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } }, 'weather in Tokyo')
    assert.equal(of('answer', 'weather').length, 1, JSON.stringify(bad))
    assert.equal(of('done').length, 1)
  }
})

test('services without a route and grounded services do not use up the tries', async () => {
  const many = { search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('a'), service('b'), service('c'), service('d'), service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } }
  assert.equal((await run(many, 'weather in Tokyo')).of('answer', 'weather')[0].service, 'open-meteo')
  many.search = (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : ['a', 'b', 'c', 'd'].map((id) => service(id, SKY)).concat(service('open-meteo', SKY)))
  assert.equal((await run(many, { question: 'weather in Tokyo', grounded: ['a', 'b', 'c', 'd'] })).of('answer', 'weather')[0].service, 'open-meteo')
})

test('an empty service list is asked again next time, a full one is not', async () => {
  let turn = 0
  const land = await world({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : (turn += 1) === 1 ? [] : [service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } })
  try {
    const agent = new Agent({ produck: new Produck({ key: 'k', base: land.base }) })
    const answers = []
    for (let ask = 0; ask < 3; ask += 1) await agent.ask({ question: 'weather in Tokyo' }, (event) => event.type === 'answer' && event.job === 'weather' && answers.push(ask))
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
    const counts = await Promise.all([1, 2, 3, 4, 5].map(() => new Promise((resolve) => agent.ask({ question: 'weather in Tokyo' }, (event) => event.type === 'done' && resolve(event.requests)))))
    assert.ok(counts.every((count) => count >= 2 && count <= 4), counts.join())
    assert.equal(land.seen.filter((hit) => hit.tool === 'search').length, 2)
  } finally {
    await land.close()
  }
})

test('when the visitor leaves, no further service is flown', async () => {
  let open = true
  const setup = { search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : ['a', 'b', 'c'].map((id) => service(id, SKY))), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: () => { open = false; return { status: 500, body: {} } } } }
  const { seen } = await run(setup, 'weather in Tokyo', { alive: () => open })
  assert.equal(seen.filter((hit) => hit.route_id === SKY).length, 1)
})

test('the second stretch of words is tried when the first is not a place', async () => {
  const setup = { search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('open-meteo', SKY)]), routes: { [GEO]: (asked) => ({ body: asked.query.name === 'Paris' ? spotIn('FR') : { results: [] } }), [SKY]: { body: { current: { temperature_2m: 9 } } } } }
  const { of } = await run(setup, 'Is Zzyzzx warmer than Paris')
  assert.equal(of('spot').length, 1)
  assert.equal(of('nobody', 'place').length, 0)
  const none = await run({ ...setup, routes: { ...setup.routes, [GEO]: { body: { results: [] } } } }, 'weather in Qqqq')
  assert.equal(none.of('nobody', 'place')[0].why, 'No service could find that place')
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
  assert.deepEqual(replies.filter((reply) => reply.error).map((reply) => reply.error.code), [-32600, -32600, -32600, -32700])
  assert.deepEqual(replies.filter((reply) => reply.result).map((reply) => reply.id).sort((a, b) => a - b), [1, 2, 10, 11])
  assert.equal(replies.find((reply) => reply.id === 2).result.protocolVersion, '2025-06-18')
})

test('the MCP tool answers through the router and names what it skipped', async () => {
  const land = await world({ search: (goal) => (goal.includes('coordinates') ? [service('geo', GEO)] : [service('paid'), service('open-meteo', SKY)]), routes: { [GEO]: { body: spotIn('JP') }, [SKY]: { body: { current: { temperature_2m: 9 } } } } })
  try {
    const { replies } = await mcp(['{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"ask_place","arguments":{"question":"weather in Tokyo"}}}'], { PRODUCK_MCP_URL: land.base })
    const text = replies[0].result.content[0].text
    assert.match(text, /Weather: 9°C now/)
    assert.match(text, /Skipped paid: no route for this job/)
    assert.equal(replies[0].result.isError, false)
  } finally {
    await land.close()
  }
})
