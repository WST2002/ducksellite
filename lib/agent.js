import { FIND_PLACE, amountIn, jobsFor, placeIn } from './jobs.js'
import { PILOTS } from './pilots.js'

const MAX_TRIES = 4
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

export class Agent {
  constructor({ produck, home = 'INR', now = Date.now }) {
    Object.assign(this, { produck, home, now, known: new Map() })
  }

  async whoCan(goal) {
    const kept = this.known.get(goal)
    if (kept && this.now() - kept.at < REMEMBER_MS) return kept.services
    const services = await this.produck.discover(goal)
    this.known.set(goal, { at: this.now(), services })
    return services
  }

  // Walks the services Produck ranked for this job, best first, until one gives a usable answer.
  async fly(job, facts, emit) {
    let services
    try {
      services = await this.whoCan(job.goal)
    } catch (error) {
      emit({ type: 'nobody', job: job.id, why: String(error.message).slice(0, 80) })
      return null
    }
    emit({ type: 'found', job: job.id, label: job.label, services: services.map(({ id, name }) => ({ id, name })) })
    for (const service of services.slice(0, MAX_TRIES)) {
      if (facts.grounded.includes(service.id)) {
        emit({ type: 'fail', job: job.id, service: service.id, why: 'grounded by you' })
        continue
      }
      const route = (service.routes ?? []).find((candidate) => PILOTS[candidate.id])
      const request = route && PILOTS[route.id].fill(facts)
      if (!request) {
        emit({ type: 'skip', job: job.id, service: service.id, why: route ? 'not needed here' : 'no route for this job' })
        continue
      }
      emit({ type: 'try', job: job.id, service: service.id, route: route.id })
      const reply = await this.produck.call(route.id, request)
      const answer = reply.ok ? read(PILOTS[route.id], reply.body, facts) : null
      if (answer) {
        emit({ type: 'answer', job: job.id, label: job.label, service: service.id, name: service.name, route: route.id, ms: reply.ms, text: answer.text, note: answer.note ?? null })
        return answer
      }
      emit({ type: 'fail', job: job.id, service: service.id, why: reply.ok ? 'answer had nothing usable' : reason(reply) })
    }
    emit({ type: 'nobody', job: job.id, why: 'No service could answer this right now' })
    return null
  }

  async ask({ question = '', place = '', grounded = [] }, emit) {
    const asked = String(question).trim()
    const where = String(place).trim() || placeIn(asked)
    const before = this.produck.requests
    const finish = () => emit({ type: 'done', requests: this.produck.requests - before })
    if (asked.length > 200 || where?.length > 60) return emit({ type: 'stopped', why: 'Keep the question under 200 characters' })
    if (!where) return emit({ type: 'stopped', why: 'Name a place, like "weather in Tokyo"' })
    const facts = { place: where, home: this.home, amount: amountIn(asked), spot: null, grounded: Array.isArray(grounded) ? grounded.filter((id) => typeof id === 'string').slice(0, 10) : [] }
    const located = await this.fly(FIND_PLACE, facts, emit)
    if (!located) return finish()
    facts.spot = located.spot
    emit({ type: 'spot', ...located.spot })
    await Promise.all(jobsFor(asked).map((job) => this.fly(job, facts, emit)))
    finish()
  }
}
