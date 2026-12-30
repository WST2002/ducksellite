import { currencyOf } from './money.js'

// What a person can ask about a place. Each goal is handed to Produck as it is, to find who can do it.
export const FIND_PLACE = { id: 'place', label: 'Location', goal: 'find the coordinates of a place by its name' }

function moneyBlock({ spot, home }) {
  const local = currencyOf(spot?.countryCode)
  if (!local) return 'I do not know which currency is used there'
  return local === home ? `It uses ${local}, the same currency you chose` : null
}

export const JOBS = [
  { id: 'weather', label: 'Weather', goal: 'weather forecast for a latitude and longitude' },
  { id: 'money', label: 'Money', goal: 'currency exchange rate between two currencies', blocked: moneyBlock },
  { id: 'about', label: 'About', goal: 'encyclopedia summary of a topic' },
  { id: 'companies', label: 'Companies', goal: 'legal entity records of registered companies' },
  { id: 'research', label: 'Research', goal: 'search scholarly research papers' },
  { id: 'code', label: 'Open source', goal: 'search GitHub repositories by keyword' }
]

export const HOMES = ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'SGD']
const OVERVIEW = ['weather', 'money', 'about']

// The jobs that were asked for, in their fixed order. Anything that is not a known job is ignored.
export function jobsFrom(asked) {
  const wanted = Array.isArray(asked) ? asked.filter((id) => typeof id === 'string') : []
  const known = JOBS.filter((job) => wanted.includes(job.id))
  return known.length ? known : JOBS.filter((job) => OVERVIEW.includes(job.id))
}
