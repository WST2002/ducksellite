import { FIND_PLACE, HOMES, JOBS, LARGEST, SMALLEST, UNSEEN, jobsFrom, placeOf } from './jobs.js'
import { PILOTS } from './pilots.js'

const MAX_FLIGHTS = 4
const REMEMBER_MS = 10 * 60 * 1000
// An older list is still used at once while a fresh one is fetched behind it, so nobody waits on a search twice.
const STALE_MS = 6 * 60 * 60 * 1000
const REFRESH_MS = 60 * 1000
const LATE = 'Ran out of time'
const WHY = { 401: 'not allowed', 402: 'out of credits', 403: 'not allowed', 404: 'nothing found', 429: 'too busy right now' }

const plain = (why) => String(why).slice(0, 80)
const reason = (reply) => WHY[reply.status] ?? (reply.status ? `error ${reply.status}` : plain(reply.why))
const given = (value) => value !== undefined && value !== null
// Gives up on a wait when the question's time is over; the caller is told, the slow call is left behind.
const hurry = (wait, ms) => {
  let timer
  const over = new Promise((_, stop) => (timer = setTimeout(() => stop(new Error(LATE)), Math.max(0, ms))))
  return Promise.race([wait, over]).finally(() => clearTimeout(timer))
}

function read(pilot, body, facts) {
  try {
    return pilot.read(body, facts)
  } catch {
    return null
  }
}

// Produck's list is outside data: keep only entries that have the shape the agent relies on, and show a name
// only as one short line of plain text.
const oneLine = (value) => value.replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
const plainId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 80 && id.replace(UNSEEN, '') === id && !/\s/.test(id)
const tidy = (list) =>
  list
    .filter((service, index) => service && plainId(service.id) && list.findIndex((other) => other?.id === service.id) === index)
    .slice(0, 8)
    .map((service) => ({
      id: service.id,
      unread: service.unread === true,
      name: (typeof service.name === 'string' && oneLine(service.name)) || service.id,
      routes: (Array.isArray(service.routes) ? service.routes : []).filter((route) => route && typeof route.id === 'string')
    }))

// Why a question cannot be flown, in words for the person asking, or null when it can.
export function problemWith({ place, jobs, amount, currency } = {}) {
  const where = placeOf(place)
  if (!where) return 'Name a place, like Tokyo'
  if ([...where].length > 60) return 'Keep the place to 60 characters or fewer'
  if (!jobsFrom(jobs).length) return `Choose at least one of: ${JOBS.map((job) => job.id).join(', ')}`
  if (given(amount) && !(typeof amount === 'number' && amount >= SMALLEST && amount <= LARGEST)) return 'The budget must be a number from 0.01 to 999,999,999,999'
  if (given(currency) && !HOMES.includes(currency)) return `The currency must be one of: ${HOMES.join(', ')}`
  return null
}

export class Agent {
  // Time is read from a clock that never steps back, so a corrected system clock cannot stretch a question's deadline.
  constructor({ produck, home = 'INR', now = () => performance.now(), patienceMs = 45000 }) {
    Object.assign(this, { produck, home, now, patienceMs, known: new Map() })
  }

  // One search per job, shared by everyone asking at the same moment. Only a complete list is kept: a failed one,
  // one with no routes at all, or one where a service's routes could not be read is asked for again next time.
  whoCan(goal, run) {
    const kept = this.known.get(goal)
    if (kept && this.now() - kept.at < REMEMBER_MS) return { services: kept.services, remembered: kept.ready }
    if (kept?.ready && this.now() - kept.at < STALE_MS) {
      if (!(this.now() - kept.asked < REFRESH_MS)) {
        kept.asked = this.now()
        this.produck.discover(goal, () => {}).then(tidy).then((list) => {
          // Only a complete list replaces the one in use.
          if (list.some((service) => service.routes.length) && !list.some((service) => service.unread)) this.known.set(goal, { at: this.now(), services: Promise.resolve(list), ready: true })
        }).catch(() => {})
      }
      return { services: kept.services, remembered: true }
    }
    // A search is shared by everyone who asks while it runs, so it is not cut short by one visitor's deadline.
    const services = this.produck.discover(goal, run.tick).then(tidy)
    const entry = { at: this.now(), services, ready: false }
    this.known.set(goal, entry)
    services.then(() => (entry.ready = true), () => {})
    services.then((list) => (list.some((service) => service.routes.length) && !list.some((service) => service.unread)) || this.known.delete(goal), () => this.known.delete(goal))
    return { services, remembered: false }
  }

  // Asks Produck who can do each job before the first visitor arrives; a search that fails here is simply asked again later.
  warm() {
    for (const job of [FIND_PLACE, ...JOBS]) this.whoCan(job.goal, { tick: () => {} }).services.catch(() => {})
  }

  // Walks the services Produck listed for this job, in its order, until one gives a usable answer.
  async fly(job, facts, emit, run) {
    const tried = []
    // Services that were not flown for a passing reason come after the ones that were flown.
    const passing = []
    let flights = 0
    let services = []
    const away = []
    let empty = false
    const failed = (service, why) => {
      tried.push(`${service.name}: ${why}`)
      emit({ type: 'fail', job: job.id, service: service.id, why })
    }
    try {
      if (!run.alive()) return null
      emit({ type: 'look', job: job.id, label: job.label })
      const listed = this.whoCan(job.goal, run)
      services = await hurry(listed.services, run.left())
      emit({ type: 'found', job: job.id, label: job.label, remembered: listed.remembered, services: services.map(({ id, name }) => ({ id, name })) })
      const routeOf = (service) => service.routes.find((candidate) => job.routes.includes(candidate.id) && Object.hasOwn(PILOTS, candidate.id))
      for (const [index, service] of services.entries()) {
        if (!run.alive() || flights === MAX_FLIGHTS) break
        // The place is needed by every job, so its service cannot be left out.
        if (job !== FIND_PLACE && facts.grounded.includes(service.id)) {
          away.push(service.name)
          emit({ type: 'skip', job: job.id, service: service.id, why: 'left out by you' })
          continue
        }
        const route = routeOf(service)
        const request = route && PILOTS[route.id].fill(facts)
        if (!request) {
          // Only a service with no route for this job is one the agent cannot fly; the other two are passing troubles.
          const why = service.unread ? 'its routes could not be read' : route ? 'this place name cannot be sent to it' : 'Ducksellite cannot fly it yet'
          if (service.unread || route) passing.push(`${service.name}: ${why}`)
          emit({ type: 'skip', job: job.id, service: service.id, why })
          continue
        }
        flights += 1
        emit({ type: 'try', job: job.id, service: service.id, route: route.id })
        const reply = await hurry(this.produck.call(route.id, request, run.tick, run.alive), run.left())
        const answer = reply.ok ? read(PILOTS[route.id], reply.body, facts) : null
        if (answer) {
          // Whether another listed service could take over if this one were left out.
          const spare = services.slice(index + 1).some((other) => !facts.grounded.includes(other.id) && routeOf(other))
          emit({ type: 'answer', spare, tried: [...tried, ...passing].slice(0, MAX_FLIGHTS), job: job.id, label: job.label, service: service.id, name: service.name, route: route.id, ms: reply.ms, text: answer.text, note: answer.note ?? null, value: answer.value ?? null })
          return answer
        }
        empty ||= reply.ok || reply.status === 404
        failed(service, reply.ok ? 'answer had nothing usable' : reason(reply))
      }
      const unflown = job !== FIND_PLACE && flights === 0 && !away.length && !tried.length && !passing.length && (services.length ? 'Produck lists services for this, but none that Ducksellite can fly yet' : 'Produck lists no service for this')
      const why = run.late() ? LATE : unflown ? unflown : job !== FIND_PLACE ? 'No service could answer this right now' : empty ? 'No place with that name was found. Check the spelling' : 'The place could not be looked up right now'
      emit({ type: 'nobody', job: job.id, label: job.label, why, tried: [...tried, ...passing].slice(0, MAX_FLIGHTS), left: away.slice(0, MAX_FLIGHTS) })
    } catch (error) {
      emit({ type: 'nobody', job: job.id, label: job.label, why: plain(error?.message ?? 'Something went wrong on this job'), tried: [...tried, ...passing].slice(0, MAX_FLIGHTS), left: away.slice(0, MAX_FLIGHTS) })
    }
    return null
  }

  // A question has one deadline for everything, so nobody waits on a row of slow services.
  async ask(input = {}, emit, { alive = () => true } = {}) {
    const problem = problemWith(input ?? {})
    if (problem) {
      emit({ type: 'stopped', why: problem })
      return emit({ type: 'done', requests: 0 })
    }
    const { place, jobs, amount, currency, grounded } = input
    const until = this.now() + this.patienceMs
    const run = { calls: 0, tick: () => (run.calls += 1), late: () => this.now() >= until, left: () => until - this.now(), alive: () => alive() && this.now() < until }
    const facts = { place: placeOf(place), home: currency ?? this.home, amount: amount ?? 1000, spot: null, grounded: Array.isArray(grounded) ? grounded.filter((id) => typeof id === 'string').slice(0, 10) : [] }
    const located = await this.fly(FIND_PLACE, facts, emit, run)
    if (located && alive()) {
      facts.spot = located.spot
      emit({ type: 'spot', ...located.spot })
      await Promise.all(
        jobsFrom(jobs).map((job) => {
          const blocked = job.blocked?.(facts)
          if (blocked) return emit({ type: 'nobody', job: job.id, label: job.label, why: blocked, calm: true, tried: [] })
          if (run.late()) return emit({ type: 'nobody', job: job.id, label: job.label, why: LATE, tried: [] })
          return this.fly(job, facts, emit, run)
        })
      )
    }
    emit({ type: 'done', requests: run.calls })
  }
}
