import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Agent, decide } from '../lib/agent.js'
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
  assert.equal(fire.why, 'listed by Produck, but none of its routes answers this question')
  assert.equal(seen.filter((call) => call.tool === 'execute').length, 1)
  const [verdict] = of('verdict')
  assert.equal(verdict.pick, 'frankfurter')
  assert.equal(verdict.backup, null)
  assert.match(verdict.line, /^Depend on Frankfurter\. No second service/)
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
  assert.match(verdict.line, /^Depend on Frankfurter\. Fall back to Twelve Data: it answered the same question within/)
  assert.deepEqual(verdict.plan, [{ service: 'frankfurter', route: FX, status: 'verified' }, { service: 'twelve-data', route: TWELVE, status: 'verified' }])
  assert.match(verdict.why[0], /^Use first: Frankfurter: its reply fits the catalog \(4 of 4 fields\); it answered the sample \(1,000 INR = 1,700 JPY\) in \d+ ms\.$/)
  assert.match(verdict.why[1], /^Backup: Twelve Data: its reply fits the catalog \(2 of 3 fields\); it answered the sample .* in \d+ ms; its answer is [\d.]+% from the first\.$/)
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
  assert.equal(decide([]).line, 'Depend on none of these yet: no service gave a sound reply.')
})

// Replies kept from one real run on 31 Dec 2026, trimmed. The declared shapes are the ones the catalog gave that day.
const live = JSON.parse(readFileSync(new URL('./live-replies.json', import.meta.url), 'utf8'))
const flown = (name, route, body, shape, need, ms) => {
  const answer = checkOf(need).read(body)
  return { service: route.split(':')[0], name, route, flown: true, ok: true, ms, shape: compare(shape, body), answer: answer ? answer.text : false, value: answer?.value ?? null }
}

test('real replies: a quote sent under other field names than the catalog declares is a fallback only by its live names', () => {
  const declared = { type: 'object', properties: { c: number, d: number, h: number, l: number, o: number, dp: number, pc: number } }
  const finnhub = flown('Finnhub', 'finnhub:get:/quote', live['finnhub:get:/quote'], declared, 'stock', 3328)
  const twelve = flown('Twelve Data', 'twelve-data:get:/price', live['twelve-data:get:/price'], { type: 'object', properties: { price: text } }, 'stock', 2715)
  assert.equal(finnhub.shape.verdict, 'drift')
  assert.equal(finnhub.answer, 'AAPL = 339.98 USD')
  const verdict = decide([finnhub, twelve])
  assert.equal(verdict.line, 'Depend on Twelve Data. Fall back to Finnhub, read by the field names it really sends: it answered the same question within 0.05%.')
  assert.deepEqual(verdict.plan, [{ service: 'twelve-data', route: 'twelve-data:get:/price', status: 'verified' }, { service: 'finnhub', route: 'finnhub:get:/quote', status: 'schema mismatch', readLive: true }])
  assert.equal(verdict.why[1], 'Backup: Finnhub: its reply does not fit the catalog (0 of 7 fields), so read it by its live field names; it answered the sample (AAPL = 339.98 USD) in 3328 ms; its answer is 0.05% from the first.')
  assert.deepEqual(verdict.care, [{ name: 'Finnhub', declared: ['c', 'd', 'h', 'l'], sent: ['change', 'current_price', 'high_price', 'low_price'] }])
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
