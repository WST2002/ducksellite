import { FIND_PLACE, amountIn, homeIn, jobsFor, placesIn } from './jobs.js'
import { PILOTS } from './pilots.js'

const MAX_FLIGHTS = 4
const REMEMBER_MS = 10 * 60 * 1000
const WHY = { 401: 'not allowed', 402: 'out of credits', 403: 'not allowed', 404: 'nothing found', 429: 'too busy right now' }

const reason = (reply) => WHY[reply.status] ?? (reply.status ? `error ${reply.status}` : String(reply.why).slice(0, 60))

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
    .filter((service) => service && typeof service.id === 'string')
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

  // One search per job, shared by everyone asking at the same moment. An empty or failed list is not kept.
  whoCan(goal, run) {
    const kept = this.known.get(goal)
    if (kept && this.now() - kept.at < REMEMBER_MS) return kept.services
    run.calls += 1
    const services = this.produck.discover(goal).then(tidy)
    this.known.set(goal, { at: this.now(), services })
    services.then((list) => list.length || this.known.delete(goal), () => this.known.delete(goal))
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
      emit({ type: 'nobody', job: job.id, label: job.label, why: String(error?.message ?? 'Something went wrong on this job').slice(0, 80) })
    }
    return null
  }

  // Tries each stretch of the question that could be a place and shows only the try that settled it.
  async locate(candidates, facts, emit, run) {
    let steps = []
    for (const place of candidates) {
      steps = []
      const located = await this.fly(FIND_PLACE, { ...facts, place }, (event) => steps.push(event), run)
      if (located) {
        steps.forEach(emit)
        return { place, spot: located.spot }
      }
    }
    steps.forEach(emit)
    return null
  }

  async ask({ question, place, grounded } = {}, emit, { alive = () => true } = {}) {
    const asked = typeof question === 'string' ? question.trim() : ''
    const typed = typeof place === 'string' ? place.trim() : ''
    const run = { calls: 0, alive }
    const stop = (why) => {
      emit({ type: 'stopped', why })
      emit({ type: 'done', requests: 0 })
    }
    if (asked.length > 200 || typed.length > 60) return stop('Keep the question under 200 characters')
    const candidates = typed ? [typed] : placesIn(asked)
    if (!candidates.length) return stop('Name a place, like "weather in Tokyo"')
    const facts = { home: homeIn(asked, this.home), amount: amountIn(asked), spot: null, grounded: Array.isArray(grounded) ? grounded.filter((id) => typeof id === 'string').slice(0, 10) : [] }
    const located = await this.locate(candidates, facts, emit, run)
    if (located) {
      Object.assign(facts, located)
      emit({ type: 'spot', ...located.spot })
      await Promise.all(
        jobsFor(asked).map((job) => {
          const blocked = job.blocked?.(facts)
          return blocked ? emit({ type: 'nobody', job: job.id, label: job.label, why: blocked, calm: true }) : this.fly(job, facts, emit, run)
        })
      )
    }
    emit({ type: 'done', requests: run.calls })
  }
}
