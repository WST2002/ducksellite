import { currencyOf } from './money.js'

// What a person can ask about a place. Each goal is handed to Produck as it is, to find who can do it.
export const FIND_PLACE = { id: 'place', label: 'Location', goal: 'find the coordinates of a place by its name' }

const words = (list) => new RegExp(`\\b(?:${list})\\b`, 'i')

function moneyBlock({ spot, home }) {
  const local = currencyOf(spot?.countryCode)
  if (!local) return 'I do not know which currency is used there'
  return local === home ? `It uses ${local}, the same currency you asked in` : null
}

export const JOBS = [
  { id: 'weather', label: 'Weather', words: words('weather|rain|raining|rainy|temperature|hot|cold|forecast|wind|windy|umbrella|sunny|snow|snowing'), goal: 'weather forecast for a latitude and longitude' },
  { id: 'money', label: 'Money', words: /\b(?:money|currency|rate|worth|convert|exchange|rupees?|dollars?|euros?|pounds?|yen|costs?|budget|inr|usd|eur|gbp|jpy|lakhs?|crores?)\b|[₹$€£¥]|\b\d[\d,.]*\s?k\b/i, goal: 'currency exchange rate between two currencies', blocked: moneyBlock },
  { id: 'about', label: 'About', words: words('about|tell me|history|known for|famous|facts'), goal: 'encyclopedia summary of a topic' },
  { id: 'companies', label: 'Companies', words: words('compan(?:y|ies)|business(?:es)?|firms?|registered|banks?'), goal: 'legal entity records of registered companies' },
  { id: 'research', label: 'Research', words: words('research|papers?|stud(?:y|ies)|science|scholars?'), goal: 'search scholarly research papers' },
  { id: 'code', label: 'Open source', words: words('github|repos?|repositor(?:y|ies)|open.?source|code|developers?'), goal: 'search GitHub repositories by keyword' }
]

const OVERVIEW = ['weather', 'money', 'about']

export function jobsFor(question) {
  const asked = JOBS.filter((job) => job.words.test(question))
  return asked.length ? asked : JOBS.filter((job) => OVERVIEW.includes(job.id))
}

const NEAR = new Set(['in', 'at', 'near'])
const LINK = new Set(['about', 'of', 'for', 'to', 'from'])
const NEVER = new Set(`and or but will would can could should do does did what whats which who how much many is are was were be it its the a an this that there here today tomorrow tonight now right please next last week weekend month year day on with me my i we us our you your dad mom mum tell show give get find check also then than if when where why
  january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday morning evening night noon
  weather rain raining rainy temperature hot cold forecast wind windy umbrella sunny snow snowing money currency rate worth convert exchange rupee rupees dollar dollars euro euros pound pounds yen cost costs budget inr usd eur gbp jpy lakh lakhs crore crores
  history known famous facts company companies business businesses firm firms registered bank banks research paper papers study studies science scholar scholars github repo repos repository repositories open source code developer developers hotels hotel photos photo trip visit travel going go`.split(/\s+/))

// Every stretch of words that could be a place, most likely first. The geocoding service has the last word.
export function placesIn(question) {
  const tokens = String(question).replace(/[?!,;:()"“”]/g, ' , ').split(/\s+/).filter(Boolean).map((token) => token.replace(/\.+$/, ''))
  const runs = []
  let run = null
  tokens.forEach((token, index) => {
    const lower = token.toLowerCase()
    const isWord = /^[\p{L}\p{M}][\p{L}\p{M}'’.-]*$/u.test(token)
    if (!isWord || NEVER.has(lower) || NEAR.has(lower) || LINK.has(lower)) {
      run = null
      return
    }
    if (!run || run.words.length === 4) {
      const before = (tokens[index - 1] ?? '').toLowerCase()
      const lead = before === 'the' ? (tokens[index - 2] ?? '').toLowerCase() : before
      run = { words: [], rank: NEAR.has(lead) ? 0 : LINK.has(lead) ? 1 : /^\p{Ll}/u.test(token) ? 3 : 2, at: index }
      runs.push(run)
    }
    run.words.push(token)
  })
  return runs.sort((a, b) => a.rank - b.rank || a.at - b.at).map((found) => found.words.join(' ')).filter((place, index, all) => all.indexOf(place) === index).slice(0, 3)
}

const SCALE = { k: 1e3, lakh: 1e5, lakhs: 1e5, crore: 1e7, crores: 1e7, million: 1e6 }
const NUMBER = /(?<!\p{L})(\d{1,3}(?: \d{3})+|\d[\d,]*(?:\.\d+)?)\s*(k|lakhs?|crores?|million)?(?![\p{L}\d])/giu
const MARK = /(?:[₹$€£¥]|\b(?:rs|inr|usd|eur|gbp|jpy|rupees?|dollars?|euros?|pounds?|yen)\b)/i

// The amount of money in the question: the number written next to a currency, else the largest number.
export function amountIn(question) {
  const found = [...String(question).matchAll(NUMBER)].map((hit) => {
    const value = Number(hit[1].replace(/[ ,]/g, '')) * (SCALE[hit[2]?.toLowerCase()] ?? 1)
    const around = question.slice(Math.max(0, hit.index - 8), hit.index) + '|' + question.slice(hit.index + hit[0].length, hit.index + hit[0].length + 9)
    return { value, marked: MARK.test(around) || Boolean(hit[2]) }
  }).filter(({ value }) => Number.isFinite(value) && value > 0 && value < 1e12)
  if (!found.length) return null
  const pool = found.some((entry) => entry.marked) ? found.filter((entry) => entry.marked) : found
  return Math.max(...pool.map((entry) => entry.value))
}

const HOMES = [['USD', /\$|\busd\b|\bdollars?\b/i], ['EUR', /€|\beur\b|\beuros?\b/i], ['GBP', /£|\bgbp\b|\bpounds?\b/i], ['JPY', /¥|\bjpy\b|\byen\b/i], ['INR', /₹|\binr\b|\brs\b|\brupees?\b/i]]

export const homeIn = (question, fallback) => HOMES.find(([, sign]) => sign.test(question))?.[0] ?? fallback
