import { currencyOf } from './money.js'

// One pilot per route the agent knows how to fly: how to ask it, and how to read what comes back.
// read() returns null when the reply holds nothing usable, so a broken reply is never shown as an answer.
const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const within = (value, low, high) => (number(value) !== null && value >= low && value <= high ? value : null)
const text = (value, max = 300) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null)
const count = (value) => value.toLocaleString('en-US')
const amount = (value) => value.toLocaleString('en-US', value >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 })

// Whole sentences only. A full stop inside a number or an abbreviation such as "U.S." is not an ending.
export function sentences(value, max) {
  const whole = value.trim().replace(/\s+/g, ' ')
  if (whole.length <= max) return whole
  let end = -1
  for (const stop of whole.matchAll(/[.!?](?=\s+\p{Lu})/gu)) {
    const last = whole.slice(0, stop.index).split(' ').at(-1)
    if (stop.index >= max) break
    if (last.length > 1 && !/^(?:\p{Lu}\.)*\p{Lu}$/u.test(last)) end = stop.index
  }
  return end > 0 ? whole.slice(0, end + 1) : `${whole.slice(0, max).replace(/\s+\S*$/, '')}…`
}

function converted({ spot, home, amount: asked }, rate) {
  const sum = asked ?? 1000
  const result = sum * rate
  if (number(rate) === null || rate <= 0 || rate > 1e7 || !Number.isFinite(result)) return null
  return `${amount(sum)} ${home} = ${amount(result)} ${currencyOf(spot?.countryCode)}`
}

const pair = ({ spot, home }) => {
  const local = currencyOf(spot?.countryCode)
  return local && local !== home ? { home, local } : null
}

const listed = (total, names, some, none) => (total === null || (total > 0 && !names.length) ? null : { text: total ? some : none })

export const PILOTS = {
  'open-meteo-geocoding:get:/v1/search': {
    fill: ({ place }) => ({ query: { name: place, count: '1' } }),
    read: (body) => {
      const hit = body?.results?.[0]
      const [lat, lon] = [within(hit?.latitude, -90, 90), within(hit?.longitude, -180, 180)]
      if (lat === null || lon === null || !text(hit.name)) return null
      const code = text(hit.country_code, 3)
      const spot = { name: text(hit.name, 60), country: text(hit.country, 60), countryCode: /^[A-Za-z]{2}$/.test(code ?? '') ? code.toUpperCase() : null, lat, lon }
      return { text: [spot.name, spot.country].filter(Boolean).join(', '), spot }
    }
  },
  'open-meteo:get:/v1/forecast': {
    fill: ({ spot }) => spot && { query: { latitude: String(spot.lat), longitude: String(spot.lon), current: 'temperature_2m,wind_speed_10m,precipitation', daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max', forecast_days: '3', timezone: 'auto' } },
    read: (body) => {
      const now = within(body?.current?.temperature_2m, -95, 65)
      if (now === null) return null
      let [high, low] = [within(body.daily?.temperature_2m_max?.[0], -95, 65), within(body.daily?.temperature_2m_min?.[0], -95, 65)]
      if (high === null || low === null || low > high) [high, low] = [null, null]
      const rain = within(body.daily?.precipitation_probability_max?.[0], 0, 100)
      const parts = [`${now}°C now`]
      if (high !== null) parts.push(`${low}° to ${high}° today`)
      if (rain !== null) parts.push(`${rain}% chance of rain`)
      const pack = [rain >= 50 && 'carry an umbrella', low !== null && low < 10 && 'pack a warm jacket', high !== null && high > 30 && 'wear light clothes'].filter(Boolean)
      const clock = /T(\d\d:\d\d)/.exec(text(body.current.time) ?? '')?.[1]
      return { text: parts.join(', '), note: [clock && `Measured at ${clock} local time`, pack.length && `Tip: ${pack.join(', ')}`].filter(Boolean).join(' · ') || null }
    }
  },
  'frankfurter:get:/rates': {
    fill: (facts) => pair(facts) && { query: { base: facts.home, quotes: pair(facts).local } },
    read: (body, facts) => {
      const row = Array.isArray(body) ? body.find((entry) => entry?.base === facts.home && entry?.quote === pair(facts)?.local) : null
      const line = row && converted(facts, row.rate)
      return line ? { text: line, note: /^\d{4}-\d\d-\d\d$/.test(row.date) ? `Rate of ${row.date}` : null } : null
    }
  },
  'twelve-data:get:/exchange_rate': {
    fill: (facts) => pair(facts) && { query: { symbol: `${facts.home}/${pair(facts).local}` } },
    read: (body, facts) => {
      const line = body?.symbol === `${facts.home}/${pair(facts)?.local}` && converted(facts, body.rate)
      return line ? { text: line } : null
    }
  },
  'wikipedia:get:/page/summary/{title}': {
    fill: ({ spot, place }) => ({ path: { title: (spot?.name ?? place).replaceAll(' ', '_') } }),
    read: (body) => (body?.type !== 'disambiguation' && text(body?.extract) ? { text: sentences(body.extract, 260) } : null)
  },
  'gleif:get:/lei-records': {
    fill: ({ spot, place }) => ({ query: { 'filter[fulltext]': spot?.name ?? place, 'page[size]': '3' } }),
    read: (body) => {
      const total = within(body?.meta?.pagination?.total, 0, 1e9)
      const names = (Array.isArray(body?.data) ? body.data : []).map((row) => text(row?.attributes?.entity?.legalName?.name, 60)).filter(Boolean)
      return listed(total, names, `${count(total ?? 0)} registered companies match, such as ${names.join('; ')}`, 'No registered company matches this name')
    }
  },
  'openalex:get:/works': {
    fill: ({ spot, place }) => ({ query: { search: spot?.name ?? place, per_page: '2' } }),
    read: (body) => {
      const total = within(body?.meta?.count, 0, 1e12)
      const titles = (Array.isArray(body?.results) ? body.results : []).map((work) => text(work?.title, 90)).filter(Boolean)
      return listed(total, titles, `${count(total ?? 0)} research papers mention it, such as "${titles[0]}"`, 'No research paper mentions it')
    }
  },
  'github:get:/search/repositories': {
    fill: ({ spot, place }) => ({ query: { q: `${spot?.name ?? place} in:name,description`, sort: 'stars', per_page: '3' } }),
    read: (body) => {
      const total = within(body?.total_count, 0, 1e12)
      const names = (Array.isArray(body?.items) ? body.items : []).map((repo) => text(repo?.full_name, 60)).filter(Boolean)
      return listed(total, names, `${count(total ?? 0)} open source projects, top: ${names.join(', ')}`, 'No open source project found')
    }
  }
}
