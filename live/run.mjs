// The same checks against the real Produck router. Free services only, unless LIVE_PAID=1.
// It fails loudly when a check does not end in a decision, and writes what it saw to docs/live-run.md.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Agent } from '../lib/agent.js'
import { CHECKS } from '../lib/checks.js'
import { loadEnv } from '../lib/env.js'
import { Produck } from '../lib/produck.js'

loadEnv(fileURLToPath(new URL('../.env', import.meta.url)))
if (!process.env.PRODUCK_API_KEY) throw new Error('PRODUCK_API_KEY is missing: put it in .env')
const paid = process.env.LIVE_PAID === '1'
const STATES = ['verified', 'partial match', 'unverified', 'schema mismatch', 'failed', 'not flown']
const agent = new Agent({ produck: new Produck({ key: process.env.PRODUCK_API_KEY }) })
const rows = []
let requests = 0
let failures = 0

for (const check of CHECKS) {
  const events = []
  await agent.check({ need: check.id, paid }, (event) => events.push(event))
  const of = (type) => events.filter((event) => event.type === type)
  try {
    assert.equal(of('done').length, 1, 'the check must end exactly once')
    assert.equal(of('nobody').length, 0, of('nobody')[0]?.why)
    const [verdict] = of('verdict')
    assert.ok(verdict, 'the check must end in a decision')
    const services = of('checked')
    assert.ok(services.length >= 1 && services.length <= 5, 'Produck lists one to five services')
    for (const service of services) {
      assert.ok(STATES.includes(service.status), `unknown state ${service.status}`)
      if (!service.flown) assert.ok(service.why, `${service.name} stayed down without a reason`)
      if (service.access === 'instant' && !paid) assert.equal(service.flown, false, `${service.name} costs credits and was flown`)
      if (service.access === 'locked' || service.access === 'none') assert.equal(service.flown, false, `${service.name} cannot be reached and was flown`)
      if (service.flown && service.ok) assert.ok(service.shape && Number.isInteger(service.ms), `${service.name} answered without a comparison`)
    }
    assert.deepEqual(verdict.plan.map((step) => step.service), services.filter((service) => ['verified', 'partial match', 'unverified', 'schema mismatch'].includes(service.status)).map((service) => service.service).sort((a, b) => verdict.plan.findIndex((step) => step.service === a) - verdict.plan.findIndex((step) => step.service === b)), 'the order holds exactly the services that answered')
    requests += of('done')[0].requests
    for (const service of services) rows.push({ need: check.label, sample: check.sample, ...service })
    console.log(`ok   ${check.id.padEnd(10)} ${verdict.line}`)
  } catch (error) {
    failures += 1
    console.log(`FAIL ${check.id.padEnd(10)} ${error.message}`)
  }
}

// A key the router does not accept must be reported as that, not as a broken service.
const locked = []
await new Agent({ produck: new Produck({ key: 'not-a-real-key' }) }).check({ need: 'rate' }, (event) => locked.push(event))
const refused = locked.find((event) => event.type === 'nobody')
try {
  assert.ok(refused, 'a wrong key must stop the check')
  assert.match(refused.why, /key/i)
  console.log(`ok   wrong key  ${refused.why}`)
} catch (error) {
  failures += 1
  console.log(`FAIL wrong key  ${error.message}`)
}

const cell = (text) => String(text).replaceAll('|', '\\|')
const shape = (row) => (!row.shape ? '' : row.shape.verdict === 'undeclared' ? 'not declared' : `${row.shape.present} of ${row.shape.declared}`)
writeFileSync(fileURLToPath(new URL('../docs/live-run.md', import.meta.url)), [
  '# Live run against the Produck router',
  '',
  `Run on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC with \`npm run live\`${paid ? ' and `LIVE_PAID=1`' : ' (free services only)'}. ${CHECKS.length} checks, ${requests} requests to Produck, ${failures} failed.`,
  '',
  '| Need | Service | Route | Access | State | Declared fields found | Time | Answer, or why it stayed down |',
  '|---|---|---|---|---|---|---|---|',
  ...rows.map((row) => `| ${row.need} | ${cell(row.name)} | ${row.route ? `\`${row.route}\`` : ''} | ${row.access === 'public' ? 'free' : row.access === 'instant' ? 'credits' : row.access === 'locked' ? 'own key' : 'no sample request'} | ${row.status} | ${shape(row)} | ${row.ms === null ? '' : `${row.ms} ms`} | ${cell(row.flown ? (row.ok ? row.answer || '' : row.why) : row.why)} |`),
  ''
].join('\n'))
console.log(`${CHECKS.length - failures - (refused ? 0 : 1)} of ${CHECKS.length} checks ended in a decision · ${requests} requests · wrote docs/live-run.md`)
process.exit(failures ? 1 : 0)
