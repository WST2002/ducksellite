import { readFileSync } from 'node:fs'
import { FIND_PLACE, HOMES, JOBS, LARGEST, SMALLEST, UNSEEN, jobsFrom, placeOf } from './jobs.js'
import { PILOTS } from './pilots.js'
import { compare } from './contract.js'
import { CHECKS, FACTS, checkOf } from './checks.js'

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

// What the results add up to. A service is sound when it answered, its reply was not far from the declared shape,
// and, where the agent can read the answer, the answer was usable.
const GRADE = { match: 0, partly: 1, undeclared: 2, drift: 3 }
const KEEP_FLIGHT_MS = 30 * 60 * 1000
const ROUTE = /^[a-z0-9][a-z0-9-]{0,40}:(get|post|put|patch|delete):\/[\w\-./{}]{0,120}$/
// Where the catalog says an input goes, and the part of the request that carries it.
const PARTS = { query: 'query', path_params: 'path', body: 'body' }

// What one flight proved about a service. A reply is verified only when it both fits the declared shape and answers the sample.
export function statusOf(result) {
  if (!result.flown) return 'not flown'
  if (!result.ok || result.answer === false) return 'failed'
  if (result.shape.verdict === 'drift') return 'schema mismatch'
  if (result.shape.verdict === 'undeclared') return 'unverified'
  return result.shape.verdict === 'partly' ? 'partial match' : 'verified'
}
const RANK = { verified: 0, 'partial match': 1, unverified: 2, 'schema mismatch': 3 }
const schemaSaid = (result) => (result.shape.verdict === 'undeclared' ? 'the catalog does not say what its reply looks like, so that could not be checked' : result.shape.verdict === 'drift' ? `its reply does not fit the catalog (${result.shape.present} of ${result.shape.declared} fields), so read it by its live field names` : result.shape.verdict === 'partly' ? `its reply fits the catalog in part (${result.shape.present} of ${result.shape.declared} fields)` : `its reply fits the catalog (${result.shape.present} of ${result.shape.declared} fields)`)

// One real run, every service flown once through Produck, kept with the reply shapes the catalog declared that day.
const RECORDED = JSON.parse(readFileSync(new URL('../data/recorded-run.json', import.meta.url), 'utf8'))
export const recordedNeeds = Object.keys(RECORDED.needs)

// The recorded run, judged again by the same code that judges a live one. Nothing is sent, so it costs nothing.
export function replay(need, emit) {
  const check = checkOf(need)
  const rows = RECORDED.needs[check?.id]
  if (!rows) {
    emit({ type: 'stopped', why: 'There is no recorded run for this need' })
    return emit({ type: 'done', requests: 0 })
  }
  emit({ type: 'look', job: check.id, label: check.label, sample: check.sample })
  emit({ type: 'found', job: check.id, label: check.label, services: rows.map((row) => ({ id: row.service, name: row.name })) })
  const results = rows.map(({ body, shape, ...row }) => {
    const piloted = check.routes[row.route] === null && PILOTS[row.route]
    const answer = piloted ? read(piloted, body, FACTS) : check.read ? read({ read: check.read }, body, FACTS) : undefined
    return { ...row, proven: 0, flown: true, ok: true, why: null, shape: compare(shape, body), answer: answer === undefined ? null : answer ? answer.text : false, value: answer?.value ?? null }
  })
  const verdict = decide(results)
  for (const result of results) emit({ type: 'landed', job: check.id, service: result.service, flown: true, ok: true })
  for (const result of results) emit({ type: 'checked', job: check.id, ...result })
  emit({ type: 'verdict', job: check.id, label: check.label, ...verdict, recorded: RECORDED.at })
  emit({ type: 'done', requests: 0 })
}

export function decide(results) {
  for (const result of results) result.status = statusOf(result)
  // Order: how well the reply fits the catalog, then a free service before one that costs credits, then the one the
  // catalog has seen answer more often. Speed is not used: a few milliseconds change from run to run.
  const usable = results.filter((result) => Object.hasOwn(RANK, result.status)).sort((a, b) => RANK[a.status] - RANK[b.status] || GRADE[a.shape.verdict] - GRADE[b.shape.verdict] || Number(a.access === 'instant') - Number(b.access === 'instant') || (b.proven ?? 0) - (a.proven ?? 0) || a.name.localeCompare(b.name))
  const [pick, backup] = usable
  const careful = (result) => result.status === 'schema mismatch'
  const renamed = (result) => careful(result) || (result.status === 'partial match' && result.shape.extra.length > 0)
  const care = usable.filter(renamed).map((result) => ({ name: result.name, declared: result.shape.missing.slice(0, 4), sent: result.shape.extra.slice(0, 4) }))
  const avoid = results.filter((result) => result.status === 'failed').map((result) => ({ name: result.name, why: !result.ok ? result.why : 'its reply held no usable answer' }))
  const unflown = results.filter((result) => !result.flown).map((result) => ({ name: result.name, why: result.why }))
  const gap = (a, b) => (a?.value && b?.value && a.value.unit === b.value.unit && a.value.n > 0 && b.value.n > 0 ? Math.round((Math.abs(a.value.n - b.value.n) / Math.max(a.value.n, b.value.n)) * 100000) / 1000 : null)
  const apart = gap(pick, backup)
  const far = apart !== null && apart > 1
  const live = (result) => (careful(result) ? `, read by the field names it really sends` : '')
  const agree = apart === null ? 'it answered the same sample' : `it answered the same question within ${apart}%`
  const flown = results.filter((result) => result.flown).length
  const waiting = unflown.filter((each) => /credits/.test(each.why)).length
  const line = !results.length ? 'Produck lists no service for this need right now.'
    : !flown ? `Nothing was tested: ${waiting ? `${waiting === 1 ? 'the one service' : `the ${waiting} services`} that can answer this ${waiting === 1 ? 'costs' : 'cost'} credits. Tick the box to test ${waiting === 1 ? 'it' : 'them'}` : 'no listed service can be reached with this key'}.`
    : !pick ? 'Depend on none of these yet: no service gave a sound reply.'
    : !backup ? `Depend on ${pick.name}${live(pick)}. There is no fallback yet: ${results.length - flown > 0 && waiting ? 'the other service that can answer this costs credits and was not tested' : 'no second service gave a sound reply'}.`
    : far ? `${pick.name} and ${backup.name} both replied, but their answers are ${apart}% apart: compare both before trusting either.`
    : `Depend on ${pick.name}${live(pick)}. Fall back to ${backup.name}${live(backup)}: ${agree}.`
  const told = (result) => `${result.name}: ${schemaSaid(result)}; it answered the sample${result.answer ? ` (${result.answer})` : ''} in ${result.ms} ms`
  const why = !pick ? [] : [
    `${far ? '' : 'Use first: '}${told(pick)}.`,
    ...(backup ? [`${far ? '' : 'Backup: '}${told(backup)}${apart === null ? '' : `; its answer is ${apart}% from the ${far ? 'other' : 'first'}`}.`] : []),
    far ? 'No order is given: the two answers are too far apart to say which one is right.' : 'How the order is chosen: a reply that fits the catalog comes first, then one that fits in part, then one that could not be checked, then one under other field names. If two are equal, a free service comes before one that costs credits.'
  ]
  const caveat = pick ? 'This is one test. It does not prove the service will be up tomorrow, and two services that agree can still both be wrong. Send the ducks again before you ship.' : null
  return { line, pick: pick?.service ?? null, backup: backup?.service ?? null, apart, plan: (far ? [] : usable).map((result) => ({ service: result.service, route: result.route, status: result.status, ...(careful(result) ? { readLive: true } : {}) })), why, caveat, care, avoid, unflown }
}

export class Agent {
  // Time is read from a clock that never steps back, so a corrected system clock cannot stretch a question's deadline.
  constructor({ produck, home = 'INR', now = () => performance.now(), patienceMs = 45000 }) {
    Object.assign(this, { produck, home, now, patienceMs, known: new Map(), surveyed: new Map(), flights: new Map() })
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

  // The richer list for a check, remembered like the plain one.
  whoOffers({ goal, routes }, run) {
    const kept = this.surveyed.get(goal)
    if (kept && this.now() - kept.at < REMEMBER_MS) return kept.services
    const services = this.produck.survey(goal, Object.keys(routes), run.tick).then((list) => tidy(list).map((service) => ({ ...service, routes: service.routes.map((route) => ({ id: route.id, access: ['public', 'instant'].includes(route.access) ? route.access : 'locked', proven: Number.isInteger(route.proven) ? route.proven : 0, needs: (Array.isArray(route.needs) ? route.needs : []).filter((need) => need && typeof need.name === 'string').slice(0, 12), shape: route.shape && typeof route.shape === 'object' ? route.shape : null })) })))
    this.surveyed.set(goal, { at: this.now(), services })
    services.then((list) => list.some((service) => service.routes.length) || this.surveyed.delete(goal), () => this.surveyed.delete(goal))
    return services
  }

  // Preflight: every service Produck lists for one need is flown once with the same sample input, and each live reply is
  // held against what the catalog declares. Ends in a decision: what to depend on, what to fall back to, what to avoid.
  async check(input = {}, emit, { alive = () => true } = {}) {
    const check = checkOf(input?.need)
    if (!check) {
      emit({ type: 'stopped', why: `Choose what to check: ${CHECKS.map((each) => each.id).join(', ')}` })
      return emit({ type: 'done', requests: 0 })
    }
    const until = this.now() + this.patienceMs
    const run = { calls: 0, tick: () => (run.calls += 1), late: () => this.now() >= until, left: () => until - this.now(), alive: () => alive() && this.now() < until }
    const paid = input.paid === true
    const results = []
    emit({ type: 'look', job: check.id, label: check.label, sample: check.sample })
    try {
      const services = (await hurry(this.whoOffers(check, run), run.left())).slice(0, 5)
      emit({ type: 'found', job: check.id, label: check.label, services: services.map(({ id, name }) => ({ id, name })) })
      await Promise.all(services.map(async (service) => {
        // The route that answers this check, one that can be reached first; a service with none is listed, not flown.
        const fitting = service.routes.filter((each) => Object.hasOwn(check.routes, each.id))
        const route = fitting.find((each) => each.access !== 'locked') ?? fitting[0] ?? null
        const piloted = route && check.routes[route.id] === null && Object.hasOwn(PILOTS, route.id)
        const result = { service: service.id, name: service.name, route: route?.id ?? null, access: route?.access ?? 'none', proven: route?.proven ?? 0, flown: false, ok: false, ms: null, why: null, shape: null, answer: null, value: null }
        results.push(result)
        const request = route && route.access !== 'locked' ? (piloted ? PILOTS[route.id].fill(FACTS) : check.routes[route.id]) : null
        if (!route) result.why = service.unread ? 'its routes could not be read' : 'Produck lists it for this need, but this check carries no sample request for any of its routes'
        else if (route.access === 'locked') result.why = 'needs your own key for this service'
        else if (!request) result.why = 'the check has no sample request for it'
        else if (route.access === 'instant' && !paid) result.why = 'it costs credits and paid flights are off'
        else if (run.alive()) {
          emit({ type: 'try', job: check.id, service: service.id, route: route.id })
          try {
            // A flight that costs credits is kept for half an hour, so the same check asked again does not spend twice.
            const seat = `${route.id} ${JSON.stringify(request)}`
            const kept = route.access === 'instant' ? this.flights.get(seat) : null
            const fresh = kept && this.now() - kept.at < KEEP_FLIGHT_MS
            const reply = fresh ? kept.reply : await hurry(this.produck.call(route.id, request, run.tick, run.alive), run.left())
            if (!fresh && route.access === 'instant' && reply.ok === true) this.flights.set(seat, { at: this.now(), reply })
            Object.assign(result, { flown: true, ok: reply.ok === true, ms: reply.ms ?? null, ...(fresh ? { agoMs: Math.round(this.now() - kept.at) } : {}) })
            if (reply.ok) {
              result.shape = compare(route.shape, reply.body)
              if (piloted || check.read) {
                const answer = piloted ? read(PILOTS[route.id], reply.body, FACTS) : read({ read: check.read }, reply.body, FACTS)
                result.answer = answer ? answer.text : false
                result.value = answer?.value ?? null
              }
            } else result.why = reason(reply)
          } catch (error) {
            Object.assign(result, { flown: true, why: plain(error?.message ?? 'the call failed') })
          }
        } else result.why = LATE
        emit({ type: 'landed', job: check.id, service: service.id, flown: result.flown, ok: result.ok })
      }))
    } catch (error) {
      emit({ type: 'nobody', job: check.id, label: check.label, why: plain(error?.message ?? 'Something went wrong on this check'), tried: [] })
      return emit({ type: 'done', requests: run.calls })
    }
    const verdict = decide(results)
    // The status of each service is known only once all are back, so the cards are sent with it then.
    for (const result of results) emit({ type: 'checked', job: check.id, ...result })
    emit({ type: 'verdict', job: check.id, label: check.label, ...verdict })
    emit({ type: 'done', requests: run.calls })
  }

  // One route the developer names, with the developer's own request: looked up in the catalog, flown once, compared.
  async probe(input = {}, emit, { alive = () => true } = {}) {
    const id = typeof input?.route === 'string' ? input.route.trim() : ''
    const request = input?.request ?? {}
    const stop = (why) => { emit({ type: 'stopped', why }); return emit({ type: 'done', requests: 0 }) }
    if (!ROUTE.test(id)) return stop('Write the route the way Produck names it, for example finnhub:get:/quote')
    if (typeof request !== 'object' || Array.isArray(request) || Object.keys(request).some((key) => !Object.hasOwn(PARTS, key)) || Object.entries(request).some(([key, part]) => key !== 'body' && (!part || typeof part !== 'object' || Array.isArray(part)))) return stop('The request must be an object with query, body or path_params, for example {"query":{"symbol":"AAPL"}}')
    const until = this.now() + this.patienceMs
    const run = { calls: 0, tick: () => (run.calls += 1), left: () => until - this.now(), alive: () => alive() && this.now() < until }
    const service = id.split(':')[0]
    const result = { service, name: service, route: id, access: 'none', proven: 0, flown: false, ok: false, ms: null, why: null, shape: null, answer: null, value: null }
    emit({ type: 'look', job: 'route', label: 'Your route', sample: JSON.stringify(request) })
    try {
      const route = await hurry(this.produck.lookup(id, run.tick), run.left())
      emit({ type: 'found', job: 'route', label: 'Your route', services: [{ id: service, name: service }] })
      const access = !route ? 'none' : ['public', 'instant'].includes(route.access) ? route.access : 'locked'
      const absent = (route?.needs ?? []).filter((need) => request[Object.keys(PARTS).find((key) => PARTS[key] === need.in) ?? 'query']?.[need.name] === undefined)
      Object.assign(result, { access, proven: route?.proven ?? 0 })
      if (!route) result.why = 'Produck does not list this route'
      else if (access === 'locked') result.why = 'needs your own key for this service'
      else if (access === 'instant' && input.paid !== true) result.why = 'it costs credits and paid flights are off'
      else if (absent.length) result.why = `the catalog says this route needs ${absent.map((need) => `${need.name} (${need.in})`).join(', ')}`
      else if (run.alive()) {
        emit({ type: 'try', job: 'route', service, route: id })
        try {
          const seat = `${id} ${JSON.stringify(request)}`
          const kept = access === 'instant' ? this.flights.get(seat) : null
          const fresh = kept && this.now() - kept.at < KEEP_FLIGHT_MS
          const reply = fresh ? kept.reply : await hurry(this.produck.call(id, { path: request.path_params, query: request.query, body: request.body }, run.tick, run.alive), run.left())
          if (!fresh && access === 'instant' && reply.ok === true) this.flights.set(seat, { at: this.now(), reply })
          Object.assign(result, { flown: true, ok: reply.ok === true, ms: reply.ms ?? null, ...(fresh ? { agoMs: Math.round(this.now() - kept.at) } : {}) })
          if (reply.ok) {
            result.shape = compare(route.shape, reply.body)
            // There is no sample to read an answer against here, so only an empty reply is called unusable.
            if (reply.body === null || reply.body === undefined || reply.body === '' || (typeof reply.body === 'object' && !Object.keys(reply.body).length)) result.answer = false
          } else result.why = reason(reply)
        } catch (error) {
          Object.assign(result, { flown: true, why: plain(error?.message ?? 'the call failed') })
        }
      } else result.why = LATE
    } catch (error) {
      emit({ type: 'nobody', job: 'route', label: 'Your route', why: plain(error?.message ?? 'Something went wrong on this check'), tried: [] })
      return emit({ type: 'done', requests: run.calls })
    }
    const verdict = decide([result])
    const { shape } = result
    const line = {
      verified: `${id} replied the way the catalog says: ${shape?.declared === 1 ? 'the 1 declared field is' : `all ${shape?.declared} declared fields are`} there.`,
      'partial match': `${id} replied, but ${shape?.missing.length} of ${shape?.declared} declared fields ${shape?.missing.length === 1 ? 'is' : 'are'} not in the reply: ${shape?.missing.slice(0, 4).join(', ')}.`,
      'schema mismatch': `${id} replied, but not the way the catalog says: ${shape?.wrong[0] ?? `${shape?.present} of ${shape?.declared} declared fields are there`}. Read it by the names it really sends.`,
      unverified: `${id} replied, but the catalog does not say what its reply looks like, so there is nothing to compare it with.`,
      failed: `${id} did not give a usable reply: ${result.why ?? 'the reply was empty'}.`,
      'not flown': `Not tested: ${result.why}.`
    }[result.status]
    emit({ type: 'landed', job: 'route', service, flown: result.flown, ok: result.ok })
    emit({ type: 'checked', job: 'route', ...result })
    emit({ type: 'verdict', job: 'route', label: 'Your route', ...verdict, line, why: [], plan: [], pick: null, caveat: result.flown ? 'This is one test, made just now, with your request. It does not prove the route will answer the same way tomorrow.' : null })
    emit({ type: 'done', requests: run.calls })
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
