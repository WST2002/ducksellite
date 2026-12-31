import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Agent } from '../lib/agent.js'
import { Produck } from '../lib/produck.js'
import { world } from '../support/world.js'

const SKY = 'open-meteo:get:/v1/forecast'
const FX = 'frankfurter:get:/rates'
const TWELVE = 'twelve-data:get:/exchange_rate'
const WIKI = 'wikipedia:get:/page/summary/{title}'
const service = (id, ...routes) => ({ id, name: id, routes: routes.map((route) => ({ id: route })) })
const sky = { current: { temperature_2m: 9.4 }, daily: { temperature_2m_max: [12], temperature_2m_min: [4], precipitation_probability_max: [20] } }

const goodDay = () => ({
  search: (goal) => {
    if (goal.includes('weather')) return [service('open-meteo', SKY)]
    if (goal.includes('currency')) return [service('frankfurter', FX), { id: 'twelve-data', name: 'twelve-data', routes: [{ id: TWELVE, access: 'instant' }] }]
    if (goal.includes('encyclopedia')) return [service('wikipedia', WIKI)]
    return []
  },
  routes: {
    [SKY]: { body: sky },
    [FX]: { body: [{ date: new Date().toISOString().slice(0, 10), base: 'INR', quote: 'JPY', rate: 1.7 }] },
    [TWELVE]: { body: { currency_pair: 'INR/JPY', rate: 1.7, timestamp: Math.floor(Date.now() / 1000) - 60 } },
    [WIKI]: { body: { title: 'Tokyo', coordinates: { lat: 35.68, lon: 139.76 }, extract: 'Tokyo is the capital of Japan.' } }
  }
})

async function fly(how, setup, input, timeoutMs = 400) {
  const land = await world(setup)
  const events = []
  try {
    const agent = new Agent({ produck: new Produck({ key: 'test-key', base: land.base, timeoutMs }) })
    await agent[how](input, (event) => events.push(event))
  } finally {
    await land.close()
  }
  const of = (type, service) => events.filter((event) => event.type === type && (!service || event.service === service))
  return { events, of, seen: land.seen }
}
const check = (setup, input, timeoutMs) => fly('check', setup, input, timeoutMs)

test('a reply that looks fine but holds an impossible temperature is refused', async () => {
  const setup = goodDay()
  setup.routes[SKY] = { body: { current: { temperature_2m: 900 } } }
  const { of } = await check(setup, { need: 'weather' })
  assert.equal(of('checked')[0].answer, false)
  assert.equal(of('checked')[0].status, 'failed')
  assert.deepEqual(of('verdict')[0].avoid, [{ name: 'open-meteo', why: 'its reply held no usable answer' }])
  assert.equal(of('verdict')[0].pick, null)
})

test('garbage replies of every shape never become an answer and never crash', async () => {
  for (const body of [null, 'oops', 42, [], { current: null }, { current: { temperature_2m: '9' } }, { current: { temperature_2m: NaN } }]) {
    const setup = goodDay()
    setup.routes[SKY] = { body }
    const { of } = await check(setup, { need: 'weather' })
    assert.equal(of('checked')[0].answer, false, JSON.stringify(body))
    assert.equal(of('checked')[0].status, 'failed', JSON.stringify(body))
    assert.equal(of('done').length, 1)
  }
})

test('a service that never answers is given up on, and the rest still finish', async () => {
  const setup = goodDay()
  setup.routes[TWELVE] = { hang: true }
  const { of } = await check(setup, { need: 'rate', paid: true }, 150)
  assert.equal(of('checked', 'twelve-data')[0].why, 'no answer in time')
  assert.equal(of('checked', 'frankfurter')[0].answer, '1,000 INR = 1,700 JPY')
  assert.equal(of('verdict')[0].pick, 'frankfurter')
  assert.equal(of('done').length, 1)
})

test('when Produck search is down the agent says so and stops', async () => {
  const { of } = await check({ search: () => 'DOWN' }, { need: 'weather' })
  assert.match(of('nobody')[0].why, /could not list the services/)
  assert.equal(of('checked').length, 0)
  assert.equal(of('done').length, 1)
})

test('a hostile value in a request is passed on only as data', async () => {
  const hostile = '"); return process.env //'
  const setup = goodDay()
  setup.search = () => [service('frankfurter', FX)]
  const sneaky = await fly('probe', setup, { route: FX, request: { query: { base: hostile, quotes: 'JPY' } } })
  const search = sneaky.seen.find((hit) => hit.tool === 'search')
  assert.ok(!search.code.includes('process.env'))
  const sent = sneaky.seen.find((hit) => hit.tool === 'execute')
  assert.equal(sent.query.base, hostile)
  assert.equal(sneaky.of('done').length, 1)
})

test('the list of services is asked once and remembered for the next question', async () => {
  const land = await world(goodDay())
  try {
    const agent = new Agent({ produck: new Produck({ key: 'k', base: land.base }) })
    await agent.check({ need: 'weather' }, () => {})
    const first = land.seen.filter((hit) => hit.tool === 'search').length
    assert.equal(first, 1)
    await agent.check({ need: 'weather' }, () => {})
    assert.equal(land.seen.filter((hit) => hit.tool === 'search').length, first)
    assert.equal(land.seen.filter((hit) => hit.tool === 'execute').length, 2)
  } finally {
    await land.close()
  }
})

test('the key is sent only as a header and a missing key is refused', async () => {
  const { seen, events } = await check(goodDay(), { need: 'weather' })
  assert.ok(seen.length > 0)
  assert.ok(!JSON.stringify(seen).includes('test-key'))
  assert.ok(!JSON.stringify(events).includes('test-key'))
  assert.throws(() => new Produck({ key: '' }), /PRODUCK_API_KEY is missing/)
})

test('a long text ends on a whole sentence', async () => {
  const setup = goodDay()
  setup.routes[WIKI] = { body: { title: 'Tokyo', coordinates: { lat: 35.68, lon: 139.76 }, extract: `Tokyo is the capital of Japan. ${'It is very large and busy. '.repeat(20)}` } }
  const about = (await check(setup, { need: 'about' })).of('checked')[0].answer
  assert.ok(about.startsWith('Tokyo is the capital of Japan.') && about.length <= 260 && about.endsWith('.'), about)
})

test('a crash inside Produck execute is a failure with its reason, never an answer', async () => {
  const setup = goodDay()
  setup.routes[SKY] = { crash: 'sandbox exploded' }
  const { of, events } = await check(setup, { need: 'weather' })
  assert.equal(of('checked')[0].why, 'Produck could not run the call')
  assert.equal(of('checked')[0].status, 'failed')
  assert.equal(of('checked')[0].answer, null)
  assert.ok(!JSON.stringify(events).includes('sandbox exploded'))
})
