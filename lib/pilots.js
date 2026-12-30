import { currencyOf } from './money.js'

// One pilot per route the agent knows how to fly: how to ask it, and how to read what comes back.
// read() returns null when the reply holds nothing usable, so a broken reply is never shown as an answer.
const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const text = (value, max = 300) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null)
// Whole sentences only, so an answer never stops in the middle of a word.
const sentences = (value, max) => {
  const whole = value.trim().match(/[^.!?]+[.!?]+(\s|$)/g) ?? []
  let kept = ''
  for (const sentence of whole) {
    if ((kept + sentence).length > max) break
    kept += sentence
  }
  return kept.trim() || `${value.trim().slice(0, max).replace(/\s+\S*$/, '')}…`
}
const round = (value) => Math.round(value * 100) / 100

export const PILOTS = {
  'open-meteo-geocoding:get:/v1/search': {
    fill: ({ place }) => ({ query: { name: place, count: '1' } }),
    read: (body) => {
      const hit = body?.results?.[0]
      const [lat, lon] = [number(hit?.latitude), number(hit?.longitude)]
      if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !text(hit.name)) return null
      const spot = { name: text(hit.name, 60), country: text(hit.country, 60), countryCode: text(hit.country_code, 2), lat, lon }
      return { text: [spot.name, spot.country].filter(Boolean).join(', '), spot }
    }
  },
  'open-meteo:get:/v1/forecast': {
    fill: ({ spot }) => spot && { query: { latitude: String(spot.lat), longitude: String(spot.lon), current: 'temperature_2m,wind_speed_10m,precipitation', daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max', forecast_days: '3', timezone: 'auto' } },
    read: (body) => {
      const now = number(body?.current?.temperature_2m)
      if (now === null || now < -95 || now > 65) return null
      const [high, low, rain] = [number(body.daily?.temperature_2m_max?.[0]), number(body.daily?.temperature_2m_min?.[0]), number(body.daily?.precipitation_probability_max?.[0])]
      const parts = [`${now}°C now`]
      if (high !== null && low !== null) parts.push(`${low}° to ${high}° today`)
      if (rain !== null) parts.push(`${rain}% chance of rain`)
      const pack = [rain >= 50 && 'carry an umbrella', low !== null && low < 10 && 'pack a warm jacket', high !== null && high > 30 && 'wear light clothes'].filter(Boolean)
      const clock = /T(\d\d:\d\d)/.exec(String(body.current.time ?? ''))?.[1]
      return { text: parts.join(', '), note: [clock && `Measured at ${clock} local time`, pack.length && `Tip: ${pack.join(', ')}`].filter(Boolean).join(' · ') || null }
    }
  },
  'frankfurter:get:/rates': {
    fill: ({ spot, home }) => {
      const local = currencyOf(spot?.countryCode)
      return local && local !== home ? { query: { base: home, quotes: local } } : null
    },
    read: (body, { spot, home, amount }) => {
      const local = currencyOf(spot?.countryCode)
      const row = Array.isArray(body) ? body.find((entry) => entry?.base === home && entry?.quote === local) : null
      const rate = number(row?.rate)
      if (rate === null || rate <= 0) return null
      const sum = amount ?? 1
      return { text: `${sum.toLocaleString('en-US')} ${home} = ${round(sum * rate).toLocaleString('en-US')} ${local}`, note: text(row.date, 10) ? `Rate of ${text(row.date, 10)}` : null }
    }
  },
  'twelve-data:get:/exchange_rate': {
    fill: ({ spot, home }) => {
      const local = currencyOf(spot?.countryCode)
      return local && local !== home ? { query: { symbol: `${home}/${local}` } } : null
    },
    read: (body, { spot, home, amount }) => {
      const local = currencyOf(spot?.countryCode)
      const rate = number(body?.rate)
      if (body?.symbol !== `${home}/${local}` || rate === null || rate <= 0) return null
      const sum = amount ?? 1
      return { text: `${sum.toLocaleString('en-US')} ${home} = ${round(sum * rate).toLocaleString('en-US')} ${local}` }
    }
  },
  'wikipedia:get:/page/summary/{title}': {
    fill: ({ spot, place }) => ({ path: { title: (spot?.name ?? place).replaceAll(' ', '_') } }),
    read: (body) => (text(body?.extract) ? { text: sentences(body.extract, 260) } : null)
  },
  'gleif:get:/lei-records': {
    fill: ({ spot, place }) => ({ query: { 'filter[fulltext]': spot?.name ?? place, 'page[size]': '3' } }),
    read: (body) => {
      const total = number(body?.meta?.pagination?.total)
      const names = (Array.isArray(body?.data) ? body.data : []).map((row) => text(row?.attributes?.entity?.legalName?.name, 60)).filter(Boolean)
      return total === null || total < 0 || (total > 0 && !names.length) ? null : { text: total ? `${total.toLocaleString('en-US')} registered companies match, such as ${names.join('; ')}` : 'No registered company matches this name' }
    }
  },
  'openalex:get:/works': {
    fill: ({ spot, place }) => ({ query: { search: spot?.name ?? place, per_page: '2' } }),
    read: (body) => {
      const total = number(body?.meta?.count)
      const titles = (Array.isArray(body?.results) ? body.results : []).map((work) => text(work?.title, 90)).filter(Boolean)
      return total === null || total < 0 || (total > 0 && !titles.length) ? null : { text: total ? `${total.toLocaleString('en-US')} research papers mention it, such as "${titles[0]}"` : 'No research paper mentions it' }
    }
  },
  'github:get:/search/repositories': {
    fill: ({ spot, place }) => ({ query: { q: `${spot?.name ?? place} in:name,description`, sort: 'stars', per_page: '3' } }),
    read: (body) => {
      const total = number(body?.total_count)
      const names = (Array.isArray(body?.items) ? body.items : []).map((repo) => text(repo?.full_name, 60)).filter(Boolean)
      return total === null || total < 0 || (total > 0 && !names.length) ? null : { text: total ? `${total.toLocaleString('en-US')} open source projects, top: ${names.join(', ')}` : 'No open source project found' }
    }
  }
}
