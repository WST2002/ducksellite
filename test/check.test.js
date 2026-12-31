import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Agent, decide, replay, recordedNeeds } from '../lib/agent.js'
import { Produck } from '../lib/produck.js'
import { compare } from '../lib/contract.js'
import { world } from '../support/world.js'
import { checkOf } from '../lib/checks.js'
import { readFileSync } from 'node:fs'

const FX = 'frankfurter:get:/rates'
const TWELVE = 'twelve-data:get:/exchange_rate'
const today = new Date().toISOString().slice(0, 10)
const number = { type: 'number' }
const text = { type: 'string' }
const setup = (twelve = { currency_pair: 'INR/JPY', rate: 1.7005, timestamp: Math.floor(Date.now() / 1000) - 60 }) => ({
  search: () => [
    { id: 'frankfurter', name: 'Frankfurter', routes: [{ id: FX, proven: 120, shape: { type: 'array', items: { type: 'object', properties: { base: text, quote: text, rate: number, date: text } } } }] },
    { id: 'twelve-data', name: 'Twelve Data', routes: [{ id: TWELVE, access: 'instant', needs: [{ name: 'symbol', in: 'query' }], shape: { type: 'object', properties: { rate: number, symbol: text, timestamp: { type: 'integer' } } } }] },
    { id: 'firecrawl', name: 'Firecrawl', routes: [{ id: 'firecrawl:post:/search', access: 'connect_required' }] }
  ],
  routes: { [FX]: { body: [{ date: today, base: 'INR', quote: 'JPY', rate: 1.7 }] }, [TWELVE]: { body: twelve } }
})
async function check(made, input) {
  const land = await world(made)
  const events = []
  try {
    await new Agent({ produck: new Produck({ key: 'k', base: land.base, timeoutMs: 2000 }) }).check(input, (event) => events.push(event))
  } finally {
    await land.close()
  }
  return { events, seen: land.seen, of: (type) => events.filter((event) => event.type === type) }
}

test('a reply is held against the declared shape without knowing the service', () => {
  const quote = { type: 'object', properties: { c: number, d: number, h: number, l: number } }
  assert.equal(compare(quote, { c: 1, d: 2, h: 3, l: 4 }).verdict, 'match')
  assert.equal(compare(quote, { c: 1, d: 2, h: 3 }).verdict, 'partly')
  assert.deepEqual(compare(quote, { current_price: 1, change: 2 }), { verdict: 'drift', declared: 4, present: 0, missing: ['c', 'd', 'h', 'l'], wrong: [], extra: ['current_price', 'change'] })
  assert.equal(compare(quote, { c: 'one', d: 2, h: 3, l: 4 }).verdict, 'drift')
  assert.equal(compare(quote, [1, 2]).wrong[0], 'reply: declared object, got array')
  assert.equal(compare(null, { any: 1 }).verdict, 'undeclared')
  assert.equal(compare({ type: 'object' }, { any: 1 }).verdict, 'undeclared')
  assert.equal(compare({ type: 'array', items: quote }, []).verdict, 'match')
  assert.equal(compare(quote, null).verdict, 'match')
})

test('a check without paid services flies only the free one and says why the others stayed down', async () => {
  const { of, seen } = await check(setup(), { need: 'rate' })
  const [fx, twelve, fire] = ['frankfurter', 'twelve-data', 'firecrawl'].map((id) => of('checked').find((event) => event.service === id))
  assert.equal(fx.flown, true)
  assert.equal(fx.shape.verdict, 'match')
  assert.equal(twelve.flown, false)
  assert.equal(twelve.why, 'it costs credits and paid flights are off')
  assert.equal(fire.why, 'Produck lists it for this need, but this check carries no sample request for any of its routes')
  assert.equal(seen.filter((call) => call.tool === 'execute').length, 1)
  const [verdict] = of('verdict')
  assert.equal(verdict.pick, 'frankfurter')
  assert.equal(verdict.backup, null)
  assert.equal(verdict.line, 'Use Frankfurter. There is no fallback yet: the other service that can answer this costs credits and was not tested.')
})

test('with paid services the second one is flown, compared with the catalog and with the first', async () => {
  const { of } = await check(setup(), { need: 'rate', paid: true })
  const twelve = of('checked').find((event) => event.service === 'twelve-data')
  assert.equal(twelve.shape.verdict, 'partly')
  assert.deepEqual(twelve.shape.missing, ['symbol'])
  assert.deepEqual(twelve.shape.extra, ['currency_pair'])
  const [verdict] = of('verdict')
  assert.deepEqual([verdict.pick, verdict.backup], ['frankfurter', 'twelve-data'])
  assert.ok(verdict.apart < 0.1)
  assert.match(verdict.line, /^Use Frankfurter first\. Fall back to Twelve Data: it answered the same question within/)
  assert.deepEqual(verdict.plan, [{ service: 'frankfurter', route: FX, status: 'verified' }, { service: 'twelve-data', route: TWELVE, status: 'partial match' }])
  assert.match(verdict.why[0], /^Use first: Frankfurter: its reply fits the catalog \(4 of 4 fields\); it answered the sample \(1,000 INR = 1,700 JPY\) in \d+ ms\.$/)
  assert.match(verdict.why[1], /^Backup: Twelve Data: its reply fits the catalog in part \(2 of 3 fields\); it answered the sample .* in \d+ ms; its answer is [\d.]+% from the first\.$/)
  assert.match(verdict.caveat, /does not prove the service will be up tomorrow/)
})

test('a service whose reply is far from the catalog, or fails, is named as one to avoid', async () => {
  const drifted = await check(setup({ pair: 'INR/JPY', price: 1.7, at: 5 }), { need: 'rate', paid: true })
  assert.deepEqual(drifted.of('verdict')[0].avoid, [{ name: 'Twelve Data', why: 'its reply held no usable answer' }])
  assert.equal(drifted.of('checked').find((event) => event.service === 'twelve-data').status, 'failed')
  assert.equal(drifted.of('verdict')[0].backup, null)
  const made = setup()
  made.routes[TWELVE] = { status: 503 }
  const failed = await check(made, { need: 'rate', paid: true })
  assert.deepEqual(failed.of('verdict')[0].avoid, [{ name: 'Twelve Data', why: 'error 503' }])
  const apart = await check(setup({ currency_pair: 'INR/JPY', rate: 1.9, timestamp: Math.floor(Date.now() / 1000) - 60 }), { need: 'rate', paid: true })
  assert.match(apart.of('verdict')[0].line, /apart: compare both before trusting either/)
})

test('an unknown check is refused before anything is sent, and no sound reply means depend on none', async () => {
  const none = await check(setup(), { need: 'everything' })
  assert.equal(none.of('stopped').length, 1)
  assert.equal(none.seen.length, 0)
  assert.equal(decide([]).line, 'Produck lists no service for this need right now.')
  const down = (name, access, why) => ({ service: name, name, route: `${name}:get:/x`, access, flown: false, ok: false, why })
  assert.equal(decide([down('a', 'instant', 'it costs credits and paid flights are off'), down('b', 'instant', 'it costs credits and paid flights are off')]).line, 'Nothing was tested: the 2 services that can answer this cost credits. Tick the box to test them.')
  const sent = (name, access, proven, ms) => ({ service: name, name, route: `${name}:get:/x`, access, proven, flown: true, ok: true, ms, shape: compare({ type: 'object', properties: { a: number } }, { a: 1 }), answer: 'x', value: null })
  // The order never depends on a few milliseconds: free comes before paid, then the one the catalog saw answer more often.
  assert.deepEqual(decide([sent('paid', 'instant', 0, 1), sent('free', 'public', 5, 900)]).plan.map((step) => step.service), ['free', 'paid'])
  assert.deepEqual(decide([sent('new', 'public', 1, 1), sent('old', 'public', 90, 900)]).plan.map((step) => step.service), ['old', 'new'])
})

// Replies kept from one real run on 31 Dec 2026, trimmed. The declared shapes are the ones the catalog gave that day.
const live = JSON.parse(readFileSync(new URL('./live-replies.json', import.meta.url), 'utf8'))
const flown = (name, route, body, shape, need, ms) => {
  const answer = checkOf(need).read(body)
  return { service: route.split(':')[0], name, route, flown: true, ok: true, ms, shape: compare(shape, body), answer: answer ? answer.text : false, value: answer?.value ?? null }
}

// The reply shapes the catalog declared for the same routes on the same day, as Produck's search returned them.
const shapes = JSON.parse(readFileSync(new URL('./live-shapes.json', import.meta.url), 'utf8'))

test('real replies: every comparison the README reports is recomputed from the saved reply and the saved catalog shape', () => {
  const seen = (key) => { const made = compare(shapes[key.replace('#btc', '')], live[key]); return [made.verdict, made.present, made.declared, made.missing.join(','), made.extra.join(',')] }
  assert.deepEqual(seen('finnhub:get:/quote'), ['drift', 0, 7, 'c,d,h,l,o,dp,pc', 'change,current_price,high_price,low_price,open_price,percent_change,previous_close,symbol'])
  assert.deepEqual(seen('companyenrich:get:/v2/companies/autocomplete'), ['drift', 0, 1, 'items', 'companies'])
  assert.deepEqual(seen('twelve-data:get:/exchange_rate'), ['partly', 2, 3, 'symbol', 'currency_pair'])
  assert.deepEqual(seen('gleif:get:/lei-records').slice(0, 3), ['match', 20, 20])
  assert.deepEqual(seen('tavily:post:/search').slice(0, 3), ['partly', 11, 16])
  assert.deepEqual(seen('frankfurter:get:/rates'), ['partly', 4, 5, '[].providers', ''])
  assert.deepEqual(seen('twelve-data:get:/price').slice(0, 3), ['match', 1, 1])
  assert.equal(seen('exa:post:/search')[0], 'undeclared')
  assert.equal(seen('coingecko:get:/simple/price')[0], 'undeclared')
  const near = (a, b) => Math.round((Math.abs(a - b) / Math.max(a, b)) * 100000) / 1000
  assert.equal(near(checkOf('stock').read(live['twelve-data:get:/price']).value.n, checkOf('stock').read(live['finnhub:get:/quote']).value.n), 0.05)
  assert.equal(near(checkOf('crypto').read(live['twelve-data:get:/price#btc']).value.n, checkOf('crypto').read(live['coingecko:get:/simple/price']).value.n), 0.257)
})

test('real replies: the reply that broke our own agent, symbol declared and currency_pair sent, is not called verified', () => {
  const body = live['twelve-data:get:/exchange_rate']
  const twelve = { service: 'twelve-data', name: 'Twelve Data', route: TWELVE, flown: true, ok: true, ms: 3370, shape: compare(shapes[TWELVE], body), answer: 'x', value: null }
  assert.equal(decide([twelve]).plan[0].status, 'partial match')
  assert.equal(checkOf('packages').read({ vulns: [{ id: 'GHSA-35jh-r3h4-6jhm' }, { id: 'GHSA-29mw-wpgm-hmr9' }] }).text, '2 known vulnerabilities, first: GHSA-35jh-r3h4-6jhm')
  assert.equal(checkOf('packages').read({}), null)
})

test('real replies: a quote sent under other field names than the catalog declares is a fallback only by its live names', () => {
  const finnhub = flown('Finnhub', 'finnhub:get:/quote', live['finnhub:get:/quote'], shapes['finnhub:get:/quote'], 'stock', 3328)
  const twelve = flown('Twelve Data', 'twelve-data:get:/price', live['twelve-data:get:/price'], shapes['twelve-data:get:/price'], 'stock', 2715)
  assert.equal(finnhub.shape.verdict, 'drift')
  assert.equal(finnhub.answer, 'AAPL = 339.98 USD')
  const verdict = decide([finnhub, twelve])
  assert.equal(verdict.line, 'Use Twelve Data first. Fall back to Finnhub, read by the field names it really sends: it answered the same question within 0.05%.')
  assert.deepEqual(verdict.plan, [{ service: 'twelve-data', route: 'twelve-data:get:/price', status: 'verified' }, { service: 'finnhub', route: 'finnhub:get:/quote', status: 'schema mismatch', readLive: true }])
  assert.equal(verdict.why[1], 'Backup: Finnhub: its reply does not fit the catalog (0 of 7 fields), so read it by its live field names; it answered the sample (AAPL = 339.98 USD) in 3328 ms; its answer is 0.05% from the first.')
  assert.deepEqual(verdict.care, [{ kind: 'mismatch', name: 'Finnhub', declared: ['c', 'd', 'h', 'l'], sent: ['change', 'current_price', 'high_price', 'low_price'] }])
  assert.deepEqual(verdict.avoid, [])
})

test('real replies: search and company replies are read for a usable answer, and an empty one is not sound', () => {
  assert.match(checkOf('search').read(live['tavily:post:/search']).text, /^\d results?, first: /)
  assert.match(checkOf('search').read(live['exa:post:/search']).text, /^\d results?, first: /)
  assert.match(checkOf('companies').read(live['companyenrich:get:/v2/companies/autocomplete']).text, /^Found Infosys/)
  assert.match(checkOf('companies').read(live['gleif:get:/lei-records']).text, /^Found INFOSYS/)
  assert.equal(checkOf('crypto').read(live['twelve-data:get:/price#btc']).value.n, 51155.69)
  for (const empty of [{}, null, { results: [] }, { results: [{ url: 'javascript:alert(1)', title: 'x' }] }]) assert.equal(checkOf('search').read(empty), null)
  for (const empty of [{}, { companies: [{ name: 'Other Ltd' }] }, { price: '0' }, { price: 'abc' }]) { assert.equal(checkOf('companies').read(empty), null); assert.equal(checkOf('stock').read(empty), null) }
})

test('a flight that costs credits is not paid for twice within half an hour, and is flown again after it', async () => {
  let clock = 0
  const land = await world(setup())
  try {
    const agent = new Agent({ produck: new Produck({ key: 'k', base: land.base, timeoutMs: 2000 }), now: () => clock })
    const fly = async () => { const seen = []; await agent.check({ need: 'rate', paid: true }, (e) => seen.push(e)); return seen.find((e) => e.type === 'checked' && e.service === 'twelve-data') }
    const paidCalls = () => land.seen.filter((call) => call.route_id === TWELVE).length
    const first = await fly()
    assert.equal(first.agoMs, undefined)
    clock += 10 * 60 * 1000
    const second = await fly()
    assert.equal(second.agoMs, 10 * 60 * 1000)
    assert.equal(second.answer, first.answer)
    assert.equal(paidCalls(), 1)
    clock += 21 * 60 * 1000
    assert.equal((await fly()).agoMs, undefined)
    assert.equal(paidCalls(), 2)
  } finally {
    await land.close()
  }
})

async function probe(made, input) {
  const land = await world(made)
  const events = []
  try {
    await new Agent({ produck: new Produck({ key: 'k', base: land.base, timeoutMs: 2000 }) }).probe(input, (event) => events.push(event))
  } finally {
    await land.close()
  }
  return { events, seen: land.seen, of: (type) => events.filter((event) => event.type === type) }
}

test('your own route: looked up in the catalog, flown once with your request, and compared with what the catalog declares', async () => {
  const run = await probe(setup(), { route: FX, request: { query: { base: 'INR', quotes: 'JPY' } } })
  const [card] = run.of('checked')
  assert.deepEqual([card.route, card.status, card.flown, card.shape.present, card.shape.declared], [FX, 'verified', true, 4, 4])
  assert.equal(run.of('verdict')[0].line, `${FX} replied the way the catalog says: all 4 declared fields are there.`)
  assert.deepEqual(run.seen.filter((call) => call.route_id === FX).map((call) => call.query), [{ base: 'INR', quotes: 'JPY' }])
  assert.equal(run.of('done').length, 1)
})

test('your own route: a paid route is not flown without the tick, a missing input is named, an unknown route is said to be unknown', async () => {
  const paid = await probe(setup(), { route: TWELVE, request: { query: { symbol: 'INR/JPY' } } })
  assert.equal(paid.of('checked')[0].why, 'it costs credits and paid flights are off')
  assert.equal(paid.seen.filter((call) => call.route_id).length, 0)
  const bare = await probe(setup(), { route: TWELVE, request: {}, paid: true })
  assert.equal(bare.of('checked')[0].why, 'the catalog says this route needs symbol (query)')
  assert.equal(bare.seen.filter((call) => call.route_id).length, 0)
  const flown = await probe(setup(), { route: TWELVE, request: { query: { symbol: 'INR/JPY' } }, paid: true })
  assert.equal(flown.of('checked')[0].status, 'partial match')
  assert.match(flown.of('verdict')[0].line, /1 of 3 declared fields is not in the reply: symbol\.$/)
  const unknown = await probe(setup(), { route: 'frankfurter:get:/nothing', request: {} })
  assert.equal(unknown.of('verdict')[0].line, 'Not tested: Produck does not list this route.')
  const locked = await probe(setup(), { route: 'firecrawl:post:/search', request: { body: { query: 'x' } } })
  assert.equal(locked.of('checked')[0].why, 'needs your own key for this service')
})

test('your own route: a route or request that is not well formed is refused before anything is sent', async () => {
  for (const input of [{ route: 'not a route' }, { route: 'x:get:/a b' }, { route: '../etc:get:/x' }, { route: FX, request: [] }, { route: FX, request: { query: 'a' } }, { route: FX, request: { headers: { a: 1 } } }, { route: 123 }, { route: FX + '/'.repeat(200) }]) {
    const run = await probe(setup(), input)
    assert.equal(run.of('stopped').length, 1, JSON.stringify(input))
    assert.equal(run.seen.length, 0)
  }
})

test('the recorded real run is judged by the same code as a live one, and sends nothing', () => {
  const lines = Object.fromEntries(recordedNeeds.map((need) => { const events = []; replay(need, (event) => events.push(event)); assert.equal(events.at(-1).requests, 0); return [need, events.find((event) => event.type === 'verdict')] }))
  assert.equal(lines.stock.line, 'Use Twelve Data first. Fall back to Finnhub, read by the field names it really sends: it answered the same question within 0.05%.')
  assert.equal(lines.rate.line, 'Use Frankfurter first. Fall back to Twelve Data: it answered the same question within 0.267%.')
  assert.deepEqual(lines.rate.care, [{ kind: 'partial', name: 'Twelve Data', declared: ['symbol'], sent: ['currency_pair'] }])
  assert.equal(lines.crypto.line, 'Use Twelve Data first. Fall back to CoinGecko: it answered the same question within 0.257%.')
  assert.equal(lines.companies.line, 'Use GLEIF first. Fall back to CompanyEnrich, read by the field names it really sends: it answered the same sample.')
  assert.equal(lines.search.line, 'Use Tavily first. Fall back to Exa: it answered the same sample.')
  assert.equal(lines.stock.recorded, '2026-12-31T08:25Z')
  const none = []
  replay('weather', (event) => none.push(event))
  assert.equal(none[0].why, 'There is no recorded run for this need')
})

test('the recorded run reads its replies as on the day they were saved, so it gives the same decision a month later', () => {
  const real = Date.now
  Date.now = () => real() + 40 * 86400000
  try {
    const events = []
    replay('rate', (event) => events.push(event))
    assert.equal(events.find((event) => event.type === 'verdict').line, 'Use Frankfurter first. Fall back to Twelve Data: it answered the same question within 0.267%.')
  } finally {
    Date.now = real
  }
})

test('when the visitor asks for paid services on a server that keeps them off, the reason says so and nothing is flown', async () => {
  const run = await check(setup(), { need: 'rate', paid: false, paidOff: true })
  assert.equal(run.of('checked').find((card) => card.service === 'twelve-data').why, 'it costs credits and paid checks are switched off on this server')
  assert.equal(run.seen.filter((call) => call.route_id === TWELVE).length, 0)
  const down = (name) => ({ service: name, name, route: `${name}:get:/x`, access: 'instant', flown: false, ok: false, why: 'it costs credits and paid checks are switched off on this server' })
  assert.equal(decide([down('a'), down('b')]).line, 'Nothing was tested: the 2 services that can answer this cost credits. Paid checks are switched off on this server.')
})

test('a number in the query of an own route is sent as text, the way Produck accepts it', async () => {
  const run = await probe(setup(), { route: FX, request: { query: { base: 'INR', amount: 5, flag: true } } })
  assert.deepEqual(run.seen.find((call) => call.route_id === FX).query, { base: 'INR', amount: '5', flag: 'true' })
})
