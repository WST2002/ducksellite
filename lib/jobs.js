// What a person can ask about a place. Each goal is handed to Produck as it is, to find who can do it.
export const FIND_PLACE = { id: 'place', label: 'Location', goal: 'find the coordinates of a place by its name' }

export const JOBS = [
  { id: 'weather', label: 'Weather', words: /weather|rain|temperature|hot|cold|forecast|wind|umbrella|sunny|snow/i, goal: 'weather forecast for a latitude and longitude' },
  { id: 'money', label: 'Money', words: /money|currency|rate|worth|convert|exchange|rupee|dollar|euro|cost|\d/i, goal: 'currency exchange rate between two currencies' },
  { id: 'about', label: 'About', words: /about|what is|tell me|history|known for|famous|facts/i, goal: 'encyclopedia summary of a topic' },
  { id: 'companies', label: 'Companies', words: /compan|business|firm|registered|bank/i, goal: 'legal entity records of registered companies' },
  { id: 'research', label: 'Research', words: /research|paper|stud(y|ies)|science|scholar/i, goal: 'search scholarly research papers' },
  { id: 'code', label: 'Open source', words: /github|repo|open.?source|code|developer/i, goal: 'search GitHub repositories by keyword' }
]

const OVERVIEW = ['weather', 'money', 'about']

export function jobsFor(question) {
  const asked = JOBS.filter((job) => job.words.test(question))
  return asked.length ? asked : JOBS.filter((job) => OVERVIEW.includes(job.id))
}

const PLACE = /\b(?:in|at|for|of|about|to|near)\s+(\p{Lu}[\p{L}.'-]*(?:\s+\p{Lu}[\p{L}.'-]*){0,3})/gu

export function placeIn(question) {
  const found = [...question.matchAll(PLACE)]
  return found.length ? found.at(-1)[1].trim() : null
}

export function amountIn(question) {
  const found = question.match(/\d[\d,]*(?:\.\d+)?/)
  const amount = found ? Number(found[0].replaceAll(',', '')) : NaN
  return Number.isFinite(amount) && amount > 0 && amount < 1e12 ? amount : null
}
