import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Agent } from '../lib/agent.js'
import { Produck } from '../lib/produck.js'
import { world } from '../support/world.js'

const GEO = 'open-meteo-geocoding:get:/v1/search'
const SKY = 'open-meteo:get:/v1/forecast'
const FX = 'frankfurter:get:/rates'
const WIKI = 'wikipedia:get:/page/summary/{title}'
const service = (id, ...routes) => ({ id, name: id, routes: routes.map((route) => ({ id: route })) })
const tokyo = { results: [{ name: 'Tokyo', country: 'Japan', country_code: 'JP', latitude: 35.69, longitude: 139.69 }] }
const sky = { current: { temperature_2m: 9.4 }, daily: { temperature_2m_max: [12], temperature_2m_min: [4], precipitation_probability_max: [20] } }

const goodDay = () => ({
  search: (goal) => {
    if (goal.includes('coordinates')) return [service('open-meteo-geocoding', GEO)]
    if (goal.includes('weather')) return [service('paid-weather', 'paid-weather:get:/now'), service('open-meteo', SKY)]
    if (goal.includes('currency')) return [service('frankfurter', FX)]
    if (goal.includes('encyclopedia')) return [service('wikipedia', WIKI)]
    return []
  },
  routes: {
    [GEO]: { body: tokyo },
    [SKY]: { body: sky },
    [FX]: { body: [{ date: new Date().toISOString().slice(0, 10), base: 'INR', quote: 'JPY', rate: 1.7 }] },
    [WIKI]: { body: { title: 'Tokyo', coordinates: { lat: 35.68, lon: 139.76 }, extract: 'Tokyo is the capital of Japan.' } }
  }
})

async function ask(setup, input, timeoutMs = 400) {
  const land = await world(setup)
  const events = []
  try {
    const agent = new Agent({ produck: new Produck({ key: 'test-key', base: land.base, timeoutMs }) })
    await agent.ask(input, (event) => events.push(event))
  } finally {
    await land.close()
  }
  const of = (type, job) => events.filter((event) => event.type === type && (!job || event.job === job))
  return { events, of, seen: land.seen }
}

test('a service the agent has no route for is skipped, and the next one answers', async () => {
  const setup = goodDay()
  setup.search = (goal) => (goal.includes('coordinates') ? [service('open-meteo-geocoding', GEO)] : [service('rich-weather', 'x:get:/sky'), service('open-meteo', SKY)])
  setup.routes['x:get:/sky'] = { refused: 'out_of_credits' }
  const { of } = await ask(setup, { place: 'Tokyo', jobs: ['weather'] })
  assert.equal(of('skip', 'weather').length, 1)
  assert.equal(of('answer', 'weather')[0].service, 'open-meteo')
})

test('a reply that looks fine but holds an impossible temperature is refused', async () => {
  const setup = goodDay()
  setup.routes[SKY] = { body: { current: { temperature_2m: 900 } } }
  const { of } = await ask(setup, { place: 'Tokyo', jobs: ['weather'] })
  assert.equal(of('answer', 'weather').length, 0)
  assert.equal(of('fail', 'weather')[0].why, 'answer had nothing usable')
  assert.equal(of('nobody', 'weather').length, 1)
})

test('garbage replies of every shape never become an answer and never crash', async () => {
  for (const body of [null, 'oops', 42, [], { current: null }, { current: { temperature_2m: '9' } }, { current: { temperature_2m: NaN } }]) {
    const setup = goodDay()
    setup.routes[SKY] = { body }
    const { of } = await ask(setup, { place: 'Tokyo', jobs: ['weather'] })
    assert.equal(of('answer', 'weather').length, 0, JSON.stringify(body))
    assert.equal(of('done').length, 1)
  }
})

test('a service that fails inside a 200 is a failure', async () => {
  const setup = goodDay()
  setup.routes[SKY] = { status: 503, body: { error: 'upstream down' } }
  const { of } = await ask(setup, { place: 'Tokyo', jobs: ['weather'] })
  assert.equal(of('fail', 'weather')[0].why, 'error 503')
  assert.equal(of('answer', 'weather').length, 0)
})

test('a service that never answers is given up on, and the rest still finish', async () => {
  const setup = goodDay()
  setup.routes[SKY] = { hang: true }
  const { of } = await ask(setup, { place: 'Tokyo', jobs: ['weather', 'money'] }, 150)
  assert.equal(of('fail', 'weather')[0].why, 'no answer in time')
  assert.equal(of('answer', 'money').length, 1)
  assert.equal(of('done').length, 1)
})

test('when the place cannot be found nothing else is asked', async () => {
  const setup = goodDay()
  setup.routes[GEO] = { body: { results: [] } }
  const { of, seen } = await ask(setup, { place: 'Qqqqzz', jobs: ['weather'] })
  assert.equal(of('nobody', 'place').length, 1)
  assert.equal(of('answer').length, 0)
  assert.equal(seen.filter((hit) => hit.route_id === SKY).length, 0)
})

test('coordinates outside the Earth are refused', async () => {
  const setup = goodDay()
  setup.routes[GEO] = { body: { results: [{ name: 'Nowhere', latitude: 400, longitude: 10 }] } }
  const { of } = await ask(setup, { place: 'Tokyo', jobs: ['weather'] })
  assert.equal(of('spot').length, 0)
})

test('when Produck search is down the agent says so and stops', async () => {
  const { of } = await ask({ search: () => 'DOWN' }, { place: 'Tokyo', jobs: ['weather'] })
  assert.match(of('nobody', 'place')[0].why, /could not list the services/)
  assert.equal(of('done').length, 1)
})

test('a request without a place is stopped before any request', async () => {
  const { of, seen } = await ask(goodDay(), { jobs: ['weather'] })
  assert.match(of('stopped')[0].why, /Name a place/)
  assert.equal(seen.length, 0)
})

test('hostile and oversized input is stopped or passed on only as data', async () => {
  const long = await ask(goodDay(), { place: 'x'.repeat(300) })
  assert.equal(long.of('stopped').length, 1)
  assert.equal(long.seen.length, 0)
  const sneaky = await ask(goodDay(), { jobs: ['weather'], place: '"); return process.env //' })
  const search = sneaky.seen.find((hit) => hit.tool === 'search')
  assert.ok(!search.code.includes('process.env'))
  const sent = sneaky.seen.find((hit) => hit.tool === 'execute')
  assert.equal(sent.query.name, '"); return process.env //')
})

test('money converts the asked amount with the rate of the right pair only', async () => {
  const { of } = await ask(goodDay(), { place: 'Tokyo', jobs: ['money'], amount: 50000 })
  assert.equal(of('answer', 'money')[0].text, '50,000 INR = 85,000 JPY')
  const wrong = goodDay()
  wrong.routes[FX] = { body: [{ base: 'USD', quote: 'JPY', rate: 150 }] }
  assert.equal((await ask(wrong, { place: 'Tokyo', jobs: ['money'] })).of('answer', 'money').length, 0)
  const negative = goodDay()
  negative.routes[FX] = { body: [{ base: 'INR', quote: 'JPY', rate: -1 }] }
  assert.equal((await ask(negative, { place: 'Tokyo', jobs: ['money'] })).of('answer', 'money').length, 0)
})

test('money inside the home country is skipped, not invented', async () => {
  const setup = goodDay()
  setup.routes[GEO] = { body: { results: [{ name: 'Delhi', country: 'India', country_code: 'IN', latitude: 28.6, longitude: 77.2 }] } }
  const { of } = await ask(setup, { place: 'Delhi', jobs: ['money'] })
  assert.equal(of('answer', 'money').length, 0)
  assert.equal(of('nobody', 'money')[0].why, 'Delhi uses INR, the currency you chose')
  assert.equal(of('try', 'money').length, 0)
})

test('a place alone gets the overview, and one bad job does not hide the others', async () => {
  const setup = goodDay()
  setup.routes[WIKI] = { status: 404, body: {} }
  const { of } = await ask(setup, { place: 'Tokyo' })
  assert.deepEqual(of('answer').map((event) => event.job).sort(), ['money', 'place', 'weather'])
  assert.equal(of('nobody', 'about').length, 1)
})

test('the list of services is asked once and remembered for the next question', async () => {
  const land = await world(goodDay())
  try {
    const agent = new Agent({ produck: new Produck({ key: 'k', base: land.base }) })
    await agent.ask({ place: 'Tokyo', jobs: ['weather'] }, () => {})
    const first = land.seen.filter((hit) => hit.tool === 'search').length
    await agent.ask({ place: 'Tokyo', jobs: ['weather'] }, () => {})
    assert.equal(land.seen.filter((hit) => hit.tool === 'search').length, first)
  } finally {
    await land.close()
  }
})

test('the key is sent only as a header and a missing key is refused', async () => {
  const { seen } = await ask(goodDay(), { place: 'Tokyo', jobs: ['weather'] })
  assert.ok(!JSON.stringify(seen).includes('test-key'))
  assert.throws(() => new Produck({ key: '' }), /PRODUCK_API_KEY is missing/)
})

test('only what was asked is answered, and a long text ends on a whole sentence', async () => {
  const setup = goodDay()
  setup.routes[WIKI] = { body: { title: 'Tokyo', coordinates: { lat: 35.68, lon: 139.76 }, extract: `Tokyo is the capital of Japan. ${'It is very large and busy. '.repeat(20)}` } }
  const asked = await ask(setup, { place: 'Tokyo', jobs: ['weather', 'money'] })
  assert.deepEqual(asked.of('answer').map((event) => event.job).sort(), ['money', 'place', 'weather'])
  const about = (await ask(setup, { place: 'Tokyo', jobs: ['about'] })).of('answer', 'about')[0].text
  assert.ok(about.length <= 260 && about.endsWith('.'), about)
})

test('a crash inside Produck execute is a failure with its reason, never an answer', async () => {
  const setup = goodDay()
  setup.routes[SKY] = { crash: 'sandbox exploded' }
  const { of } = await ask(setup, { place: 'Tokyo', jobs: ['weather'] })
  assert.equal(of('fail', 'weather')[0].why, 'Produck could not run the call')
  assert.equal(of('answer', 'weather').length, 0)
})

test('a grounded service is never called, and the next one answers or nobody does', async () => {
  const setup = goodDay()
  const land = await world(setup)
  const events = []
  try {
    const agent = new Agent({ produck: new Produck({ key: 'k', base: land.base }) })
    await agent.ask({ place: 'Tokyo', jobs: ['weather', 'money'], grounded: ['open-meteo', 42, null] }, (event) => events.push(event))
  } finally {
    await land.close()
  }
  assert.equal(land.seen.filter((hit) => hit.route_id === SKY).length, 0)
  assert.equal(events.filter((event) => event.type === 'skip' && event.job === 'weather' && event.why === 'left out by you').length, 1)
  assert.equal(events.filter((event) => event.type === 'nobody' && event.job === 'weather').length, 1)
  assert.equal(events.filter((event) => event.type === 'answer' && event.job === 'money').length, 1)
})

test('weather gives the local time and a packing tip only from real numbers', async () => {
  const setup = goodDay()
  setup.routes[SKY] = { body: { current: { time: `${new Date().toISOString().slice(0, 10)}T05:15`, temperature_2m: 3 }, daily: { temperature_2m_max: [9], temperature_2m_min: [2], precipitation_probability_max: [82] } } }
  const { of } = await ask(setup, { place: 'Tokyo', jobs: ['weather'] })
  assert.equal(of('answer', 'weather')[0].note, 'As of 05:15 local time · Tip: carry an umbrella, pack a warm jacket')
  assert.equal((await ask(goodDay(), { place: 'Tokyo', jobs: ['weather'] })).of('answer', 'weather')[0].note, 'Tip: pack a warm jacket')
})

test('when the first money service is out of credits the second one answers with the same pair', async () => {
  const setup = goodDay()
  const TWELVE = 'twelve-data:get:/exchange_rate'
  setup.search = (goal) => (goal.includes('coordinates') ? [service('open-meteo-geocoding', GEO)] : [service('twelve-data', TWELVE), service('frankfurter', FX)])
  setup.routes[TWELVE] = { refused: 'out_of_credits' }
  const first = await ask(setup, { place: 'Tokyo', jobs: ['money'] })
  assert.equal(first.of('fail', 'money')[0].why, 'out of credits')
  assert.equal(first.of('answer', 'money')[0].service, 'frankfurter')
  setup.routes[TWELVE] = { body: { symbol: 'USD/JPY', rate: 150 } }
  assert.equal((await ask(setup, { place: 'Tokyo', jobs: ['money'] })).of('answer', 'money')[0].service, 'frankfurter')
  setup.routes[TWELVE] = { body: { symbol: 'INR/JPY', rate: 1.7 } }
  assert.equal((await ask(setup, { place: 'Tokyo', jobs: ['money'], amount: 100 })).of('answer', 'money')[0].text, '100 INR = 170 JPY')
})

test('a money answer carries its number, and with that service left out the next one gives its own', async () => {
  const TWELVE = 'twelve-data:get:/exchange_rate'
  const world = () => {
    const setup = goodDay()
    setup.search = (goal) => (goal.includes('coordinates') ? [service('open-meteo-geocoding', GEO)] : [service('frankfurter', FX), service('twelve-data', TWELVE)])
    setup.routes[TWELVE] = { body: { currency_pair: 'INR/JPY', rate: 1.7, timestamp: Math.floor(Date.now() / 1000) - 60 } }
    return setup
  }
  const base = { place: 'Tokyo', jobs: ['money'], amount: 1000, currency: 'INR' }
  const [one] = (await ask(world(), base)).of('answer', 'money')
  assert.equal(one.service, 'frankfurter')
  assert.equal(one.value.unit, 'JPY')
  const [two] = (await ask(world(), { ...base, grounded: ['frankfurter'] })).of('answer', 'money')
  assert.equal(two.service, 'twelve-data')
  assert.deepEqual(two.value, { n: 1700, unit: 'JPY' })
  assert.ok(Math.abs(two.value.n - one.value.n) / one.value.n < 0.2)
})
