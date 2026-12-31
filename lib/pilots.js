import { currencyOf } from './money.js'
import { UNSEEN } from './jobs.js'

// One pilot per route the agent knows how to fly: how to ask it, and how to read what comes back.
// read() returns null when the reply holds nothing usable, so a broken reply is never shown as an answer.
const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const within = (value, low, high) => (number(value) !== null && value >= low && value <= high ? value : null)
const whole = (value, high) => (Number.isInteger(value) && value >= 0 && value <= high ? value : null)
// Cut at a word, with a mark that something was left out.
const clip = (value, max) => (value.length <= max ? value : `${value.slice(0, max - 1).replace(/\s+\S*$/, '').replace(/[\ud800-\udbff]$/, '')}…`)
const text = (value, max = 300) => (typeof value === 'string' && value.replace(UNSEEN, ' ').trim() ? clip(value.replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim(), max) : null)
const count = (value) => value.toLocaleString('en-US')
const amount = (value) => value.toLocaleString('en-US', value >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 })
const degrees = (value) => Math.round(value * 10) / 10 + 0
// Letters and digits only, without accents, so "Reykjavík" and "Reykjavik" are the same title.
const bare = (value) => (typeof value === 'string' ? value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : '')
const many = (total, one, more) => `${count(total)} ${total === 1 ? one : more}`

// Whole sentences only. A full stop inside a number or an abbreviation such as "U.S." is not an ending.
export function sentences(value, max) {
  const all = value.trim().replace(/\s+/g, ' ')
  if (all.length <= max) return all
  let end = -1
  for (const stop of all.matchAll(/[.!?](?=\s+\p{Lu})/gu)) {
    const last = all.slice(0, stop.index).split(' ').at(-1)
    if (stop.index >= max) break
    if (last.length > 1 && !/^(?:\p{Lu}\.)*\p{Lu}$/u.test(last)) end = stop.index
  }
  return end > 0 ? all.slice(0, end + 1) : `${all.slice(0, max).replace(/\s+\S*$/, '')}…`
}

function converted({ spot, home, amount: sum }, rate) {
  const result = sum * rate
  if (number(rate) === null || rate < 1e-7 || rate > 1e7 || !Number.isFinite(result)) return null
  return `${amount(sum)} ${home} = ${amount(result)} ${currencyOf(spot?.countryCode)}`
}
// The number an answer stands on, so a second service's answer can be compared with it.
const worth = ({ spot, amount: sum }, rate) => ({ n: sum * rate, unit: currencyOf(spot?.countryCode) })

const pair = ({ spot, home }) => {
  const local = currencyOf(spot?.countryCode)
  return local && local !== home ? { home, local } : null
}

// Within so many degrees of the found place, across the date line too.
const close = (lat, lon, spot, reach) => Math.abs(lat - spot.lat) <= reach && Math.min(Math.abs(lon - spot.lon), 360 - Math.abs(lon - spot.lon)) <= reach
// Only real tags are removed, in one pass over a text of limited length, so "<18 and >65" stays as written.
const untagged = (value) => value.slice(0, 8000).replace(/<\/?[a-z][^<>]{0,80}>/gi, ' ')
const realDay = (value) => typeof value === 'string' && /^20\d\d-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value))

// A count with up to three examples. A count that does not fit its examples is refused.
function listed(total, names, one, more, none) {
  if (total === null || (total > 0) !== (names.length > 0)) return null
  const shown = names.slice(0, Math.min(3, total))
  return { text: total ? `${many(total, one, more)}, for example ${shown.join('; ')}` : none }
}

export const PILOTS = {
  'open-meteo-geocoding:get:/v1/search': {
    fill: ({ place }) => ({ query: { name: place, count: '1' } }),
    read: (body) => {
      const hit = body?.results?.[0]
      const [lat, lon] = [within(hit?.latitude, -90, 90), within(hit?.longitude, -180, 180)]
      if (lat === null || lon === null || (lat === 0 && lon === 0) || !text(hit.name)) return null
      const code = text(hit.country_code, 3)
      const spot = { name: text(hit.name, 60), country: text(hit.country, 60), countryCode: /^[A-Za-z]{2}$/.test(code ?? '') ? code.toUpperCase() : null, lat, lon }
      return { text: [spot.name, text(hit.admin1, 60), spot.country].filter((part, index, all) => part && all.indexOf(part) === index).join(', '), note: `${Math.abs(degrees(lat))}°${lat < 0 ? 'S' : 'N'}, ${Math.abs(degrees(lon))}°${lon < 0 ? 'W' : 'E'}`, spot }
    }
  },
  'open-meteo:get:/v1/forecast': {
    fill: ({ spot }) => spot && { query: { latitude: String(spot.lat), longitude: String(spot.lon), current: 'temperature_2m,wind_speed_10m,precipitation', daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max', forecast_days: '3', timezone: 'auto' } },
    read: (body, facts) => {
      const now = within(body?.current?.temperature_2m, -95, 65)
      if (now === null) return null
      // A forecast for other coordinates, or in another unit, is not an answer for this place.
      const stated = body.latitude !== undefined || body.longitude !== undefined
      if (facts?.spot && stated && (number(body.latitude) === null || number(body.longitude) === null || !close(body.latitude, body.longitude, facts.spot, 1))) return null
      const unit = body.current_units?.temperature_2m
      if (unit !== undefined && unit !== '°C') return null
      let [high, low] = [within(body.daily?.temperature_2m_max?.[0], -95, 65), within(body.daily?.temperature_2m_min?.[0], -95, 65)]
      if (high === null || low === null || low > high || now < low - 5 || now > high + 5) [high, low] = [null, null]
      const rain = within(body.daily?.precipitation_probability_max?.[0], 0, 100)
      const parts = [`${degrees(now)}°C now`]
      if (high !== null) parts.push(`${degrees(low)}° to ${degrees(high)}° today`)
      // Around freezing it falls as snow.
      const frozen = degrees(now) <= 2 && (high === null || degrees(high) <= 3)
      if (rain !== null) parts.push(`${Math.round(rain)}% chance of ${frozen ? 'snow' : 'rain'}`)
      const pack = [rain >= 50 && (frozen ? 'expect snow' : 'carry an umbrella'), low !== null && low < 10 && 'pack a warm jacket', high !== null && high > 30 && 'wear light clothes'].filter(Boolean)
      const stamp = text(body.current.time) ?? ''
      const age = Math.abs(Date.parse(stamp.slice(0, 10)) - Date.now())
      // A forecast from another week is not today's weather.
      if (age >= 2 * 86400000) return null
      const clock = age < 2 * 86400000 && /T([01]\d|2[0-3]):([0-5]\d)/.exec(stamp)
      const [next, nextLow] = [within(body.daily?.temperature_2m_max?.[1], -95, 65), within(body.daily?.temperature_2m_min?.[1], -95, 65)]
      const tomorrow = next !== null && nextLow !== null && nextLow <= next && `Tomorrow ${degrees(nextLow)}° to ${degrees(next)}°`
      return { text: parts.join(', '), note: [tomorrow, clock && `As of ${clock[1]}:${clock[2]} local time`, pack.length && `Tip: ${pack.join(', ')}`].filter(Boolean).join(' · ') || null }
    }
  },
  'frankfurter:get:/rates': {
    fill: (facts) => pair(facts) && { query: { base: facts.home, quotes: pair(facts).local } },
    read: (body, facts) => {
      const rows = (Array.isArray(body) ? body : []).filter((entry) => entry?.base === facts.home && entry?.quote === pair(facts)?.local)
      // A row whose date cannot be read is not used; a reply that gives no date at all is shown without one.
      const dated = rows.filter((entry) => realDay(entry.date)).sort((a, b) => b.date.localeCompare(a.date))
      const row = dated[0] ?? (rows.every((entry) => entry.date === undefined) ? rows[0] : null)
      const line = row && converted(facts, row.rate)
      if (!line) return null
      if (!dated.length) return { text: line, note: null, value: worth(facts, row.rate) }
      // Markets close for weekends and holidays, so a rate may be some days old, but not from another month or the future.
      const age = (Date.now() - Date.parse(row.date)) / 86400000
      return age > 10 || age < -1 ? null : { text: line, note: `Rate on ${row.date}`, value: worth(facts, row.rate) }
    }
  },
  'twelve-data:get:/exchange_rate': {
    fill: (facts) => pair(facts) && { query: { symbol: `${facts.home}/${pair(facts).local}` } },
    read: (body, facts) => {
      // The service names the pair it priced; the live reply calls it currency_pair.
      const line = (body?.currency_pair ?? body?.symbol) === `${facts.home}/${pair(facts)?.local}` && body.status !== 'error' && body.code === undefined && converted(facts, body.rate)
      if (!line) return null
      if (body.timestamp === undefined) return { text: line, value: worth(facts, body.rate) }
      // The time of the rate, in seconds; an old or unreadable one is refused.
      const age = (Date.now() - within(body.timestamp, 1, 1e11) * 1000) / 86400000
      return age >= -1 && age <= 10 ? { text: line, note: `Rate on ${new Date(body.timestamp * 1000).toISOString().slice(0, 10)}`, value: worth(facts, body.rate) } : null
    }
  },
  'wikipedia:get:/page/summary/{title}': {
    fill: ({ spot, place }) => (/[\/?#%]/.test(spot?.name ?? place) ? null : { path: { title: (spot?.name ?? place).replaceAll(' ', '_') } }),
    read: (body, { spot, place }) => {
      const extract = text(typeof body?.extract === 'string' ? untagged(body.extract) : null, 4000)
      const isList = String(body?.type).toLowerCase() === 'disambiguation' || /\b(?:may|can|commonly|most often)(?: also)? refers? to\b/i.test((extract ?? '').slice(0, 160))
      const [title, asked] = [body?.title, spot?.name ?? place].map(bare)
      // The same name, or the name with a qualifier ("Georgia (country)", "Batman, Turkey"): "Tokyo Tower" is another thing.
      const raw = typeof body?.title === 'string' ? body.title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim() : ''
      const head = bare(raw.split(/,| \(/)[0])
      const same = title && asked && (title === asked || [asked, `${asked} city`, `${asked} province`].includes(head) || (title.length >= 4 && asked.startsWith(`${title} `)))
      // The page must be about a place, and about this one: a comic hero or another town of the same name is refused.
      const here = body?.coordinates
      const near = typeof spot?.lat !== 'number' || (within(here?.lat, -90, 90) !== null && within(here?.lon, -180, 180) !== null && close(here.lat, here.lon, spot, 5))
      return extract && extract.length >= 15 && extract.includes(' ') && !isList && same && near ? { text: sentences(extract, 260) } : null
    }
  },
  'gleif:get:/lei-records': {
    fill: ({ spot, place }) => ({ query: { 'filter[fulltext]': spot?.name ?? place, 'page[size]': '3' } }),
    read: (body) => {
      const names = (Array.isArray(body?.data) ? body.data.slice(0, 3) : []).map((row) => text(row?.attributes?.entity?.legalName?.name, 60)).filter(Boolean)
      return listed(whole(body?.meta?.pagination?.total, 1e9), names, 'registered company has this name in its records', 'registered companies have this name in their records', 'No registered company has this name in its records')
    }
  },
  'openalex:get:/works': {
    fill: ({ spot, place }) => ({ query: { search: spot?.name ?? place, per_page: '2' } }),
    read: (body) => {
      const titles = (Array.isArray(body?.results) ? body.results : []).map((work) => text(typeof work?.title === 'string' ? untagged(work.title) : null, 90)).filter(Boolean).slice(0, 1)
      return listed(whole(body?.meta?.count, 1e12), titles, 'research paper mentions this name', 'research papers mention this name', 'No research paper mentions this name')
    }
  },
  'github:get:/search/repositories': {
    fill: ({ spot, place }) => ({ query: { q: `${spot?.name ?? place} in:name,description`, sort: 'stars', per_page: '3' } }),
    read: (body) => {
      if (body?.incomplete_results) return null
      const names = (Array.isArray(body?.items) ? body.items.slice(0, 3) : []).map((repo) => text(repo?.full_name, 60)).filter(Boolean)
      return listed(whole(body?.total_count, 1e12), names, 'open source project uses this name', 'open source projects use this name', 'No open source project uses this name')
    }
  }
}
