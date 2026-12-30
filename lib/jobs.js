import { currencyOf } from './money.js'

// What a person can ask about a place. Each goal is handed to Produck as it is, to find who can do it.
// A job flies only its own routes, so a service Produck ranks for one job can never answer another.
export const FIND_PLACE = { id: 'place', label: 'Location', goal: 'find the coordinates of a place by its name', routes: ['open-meteo-geocoding:get:/v1/search'] }

function moneyBlock({ spot, home }) {
  const local = currencyOf(spot?.countryCode)
  if (!local) return 'The currency used there is not known'
  return local === home ? `${spot.name} uses ${local}, the currency you chose` : null
}

export const JOBS = [
  { id: 'weather', label: 'Weather', goal: 'weather forecast for a latitude and longitude', routes: ['open-meteo:get:/v1/forecast'] },
  { id: 'money', label: 'Money', goal: 'currency exchange rate between two currencies', routes: ['frankfurter:get:/rates', 'twelve-data:get:/exchange_rate'], blocked: moneyBlock },
  { id: 'about', label: 'About', goal: 'encyclopedia summary of a topic', routes: ['wikipedia:get:/page/summary/{title}'] },
  { id: 'companies', label: 'Companies', goal: 'legal entity records of registered companies', routes: ['gleif:get:/lei-records'] },
  { id: 'research', label: 'Research', goal: 'search scholarly research papers', routes: ['openalex:get:/works'] },
  { id: 'code', label: 'Open source', goal: 'search GitHub repositories by keyword', routes: ['github:get:/search/repositories'] }
]

export const HOMES = ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'SGD']
export const SMALLEST = 0.01
export const LARGEST = 999_999_999_999
const OVERVIEW = ['weather', 'money', 'about']
export const UNSEEN = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g

// The place as it will be sent on: no hidden characters, single spaces.
export const placeOf = (value) => (typeof value === 'string' ? value.replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim() : '')

// The jobs that were asked for, in their fixed order. Nothing said means the overview; a list with no known job is empty.
export function jobsFrom(asked) {
  if (asked === undefined || asked === null) return JOBS.filter((job) => OVERVIEW.includes(job.id))
  const wanted = Array.isArray(asked) ? asked : []
  return JOBS.filter((job) => wanted.includes(job.id))
}
