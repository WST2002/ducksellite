import { FIND_PLACE, HOMES, jobsFrom } from './jobs.js'
import { PILOTS } from './pilots.js'

const MAX_FLIGHTS = 4
const REMEMBER_MS = 10 * 60 * 1000
const WHY = { 401: 'not allowed', 402: 'out of credits', 403: 'not allowed', 404: 'nothing found', 429: 'too busy right now' }

const UNSEEN = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g
const plain = (why) => (/fetch failed|ECONN|ENOTFOUND|EAI_AGAIN/.test(why) ? 'Produck could not be reached' : String(why).slice(0, 80))
const reason = (reply) => WHY[reply.status] ?? (reply.status ? `error ${reply.status}` : plain(reply.why))

function read(pilot, body, facts) {
  try {
    return pilot.read(body, facts)
  } catch {
    return null
  }
}

// Produck's list is outside data: keep only entries that have the shape the agent relies on.
const tidy = (list) =>
  list
    .filter((service, index) => service && typeof service.id === 'string' && list.findIndex((other) => other?.id === service.id) === index)
    .slice(0, 8)
    .map((service) => ({
      id: service.id,
      name: typeof service.name === 'string' && service.name ? service.name.slice(0, 60) : service.id,
      routes: (Array.isArray(service.routes) ? service.routes : []).filter((route) => route && typeof route.id === 'string')
    }))

export class Agent {
  constructor({ produck, home = 'INR', now = Date.now }) {
    Object.assign(this, { produck, home, now, known: new Map() })
  }

  // One search per job, shared by everyone asking at the same moment. A failed list, or one with no routes at all, is not kept.
  whoCan(goal, run) {
    const kept = this.known.get(goal)
    if (kept && this.now() - kept.at < REMEMBER_MS) return kept.services
    run.calls += 1
    const services = this.produck.discover(goal).then(tidy)
    this.known.set(goal, { at: this.now(), services })
    services.then((list) => list.some((service) => service.routes.length) || this.known.delete(goal), () => this.known.delete(goal))
    return services
  }

  // Walks the services Produck ranked for this job, best first, until one gives a usable answer.
  async fly(job, facts, emit, run) {
    try {
      const services = await this.whoCan(job.goal, run)
      emit({ type: 'found', job: job.id, label: job.label, services: services.map(({ id, name }) => ({ id, name })) })
      let flights = 0
      for (const service of services) {
        if (!run.alive() || flights === MAX_FLIGHTS) break
        if (facts.grounded.includes(service.id)) {
          emit({ type: 'fail', job: job.id, service: service.id, why: 'grounded by you' })
          continue
        }
        const route = service.routes.find((candidate) => Object.hasOwn(PILOTS, candidate.id))
        const request = route && PILOTS[route.id].fill(facts)
        if (!request) {
          emit({ type: 'skip', job: job.id, service: service.id, why: 'no route for this job' })
          continue
        }
        flights += 1
        run.calls += 1
        emit({ type: 'try', job: job.id, service: service.id, route: route.id })
        const reply = await this.produck.call(route.id, request)
        const answer = reply.ok ? read(PILOTS[route.id], reply.body, facts) : null
        if (answer) {
          emit({ type: 'answer', job: job.id, label: job.label, service: service.id, name: service.name, route: route.id, ms: reply.ms, text: answer.text, note: answer.note ?? null })
          return answer
        }
        emit({ type: 'fail', job: job.id, service: service.id, why: reply.ok ? 'answer had nothing usable' : reason(reply) })
      }
      emit({ type: 'nobody', job: job.id, label: job.label, why: job === FIND_PLACE ? 'No service could find that place' : 'No service could answer this right now' })
    } catch (error) {
      emit({ type: 'nobody', job: job.id, label: job.label, why: plain(error?.message ?? 'Something went wrong on this job') })
    }
    return null
  }

  async ask({ place, jobs, amount, currency, grounded } = {}, emit, { alive = () => true } = {}) {
    const where = typeof place === 'string' ? place.replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim() : ''
    const run = { calls: 0, alive }
    const stop = (why) => {
      emit({ type: 'stopped', why })
      emit({ type: 'done', requests: 0 })
    }
    if (!where) return stop('Name a place, like Tokyo')
    if (where.length > 60) return stop('Keep the place under 60 characters')
    const facts = {
      place: where,
      home: HOMES.includes(currency) ? currency : this.home,
      amount: typeof amount === 'number' && amount > 0 && amount < 1e12 ? amount : 1000,
      spot: null,
      grounded: Array.isArray(grounded) ? grounded.filter((id) => typeof id === 'string').slice(0, 10) : []
    }
    const located = await this.fly(FIND_PLACE, facts, emit, run)
    if (located) {
      facts.spot = located.spot
      emit({ type: 'spot', ...located.spot })
      await Promise.all(
        jobsFrom(jobs).map((job) => {
          const blocked = job.blocked?.(facts)
          return blocked ? emit({ type: 'nobody', job: job.id, label: job.label, why: blocked, calm: true }) : this.fly(job, facts, emit, run)
        })
      )
    }
    emit({ type: 'done', requests: run.calls })
  }
}
