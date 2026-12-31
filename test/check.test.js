import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Agent, decide } from '../lib/agent.js'
import { Produck } from '../lib/produck.js'
import { compare } from '../lib/contract.js'
import { world } from '../support/world.js'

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
  assert.equal(twelve.why, 'costs credits: not flown')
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
  assert.deepEqual(verdict.plan, [{ service: 'frankfurter', route: FX }, { service: 'twelve-data', route: TWELVE }])
})

test('a service whose reply is far from the catalog, or fails, is named as one to avoid', async () => {
  const drifted = await check(setup({ pair: 'INR/JPY', price: 1.7, at: 5 }), { need: 'rate', paid: true })
  assert.match(drifted.of('verdict')[0].avoid[0].why, /does not match the catalog \(0 of 3 declared fields\)/)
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
