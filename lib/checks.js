// What a developer can send a duck to check before an agent depends on it. Each goal is handed to Produck as it is.
// A check flies only the routes that answer its own question, so a service Produck ranks loosely is listed, not flown.
// A route set to null is asked by its pilot; any other value is the sample request itself.
const QUESTION = 'What is the population of Tokyo?'
// Whether a reply answers the sample question, for routes that have no pilot. Field names are tried as declared and as sent.
const positive = (value) => { const n = typeof value === 'string' ? Number(value) : value; return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null }
const short = (value, max = 80) => (typeof value === 'string' && value.trim() ? value.replace(/\s+/g, ' ').trim().slice(0, max) : null)
const priced = (label, unit) => (body) => { const n = positive(body?.price ?? body?.current_price ?? body?.c ?? body?.close ?? body?.bitcoin?.usd); return n === null ? null : { text: `${label} = ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${unit}`, value: { n, unit } } }
const found = (body) => { const rows = (Array.isArray(body?.results) ? body.results : []).filter((row) => /^https?:\/\//.test(row?.url ?? '')); const title = short(rows[0]?.title); return rows.length ? { text: `${rows.length} ${rows.length === 1 ? 'result' : 'results'}${title ? `, first: ${title}` : ''}` } : null }
const weak = (body) => { const list = Array.isArray(body?.vulns) ? body.vulns.filter((each) => typeof each?.id === 'string') : null; return list?.length ? { text: `${list.length} known ${list.length === 1 ? 'vulnerability' : 'vulnerabilities'}, first: ${short(list[0].id, 40)}` } : null }
const named = (body) => { const names = [...(Array.isArray(body?.data) ? body.data.map((row) => row?.attributes?.entity?.legalName?.name) : []), ...(Array.isArray(body?.companies ?? body?.items) ? (body.companies ?? body.items).map((row) => row?.name) : [])].map((name) => short(name, 50)).filter(Boolean); const hit = names.find((name) => /infosys/i.test(name)); return hit ? { text: `Found ${hit}${names.length > 1 ? ` and ${names.length - 1} more` : ''}` } : null }
export const CHECKS = [
  { id: 'rate', label: 'Currency rate', goal: 'currency exchange rate between two currencies', sample: '1,000 INR in JPY', routes: { 'frankfurter:get:/rates': null, 'twelve-data:get:/exchange_rate': null } },
  { id: 'stock', label: 'Stock quote', goal: 'stock quote for a ticker symbol', sample: 'AAPL', read: priced('AAPL', 'USD'), routes: { 'finnhub:get:/quote': { query: { symbol: 'AAPL' } }, 'twelve-data:get:/quote': { query: { symbol: 'AAPL' } }, 'twelve-data:get:/price': { query: { symbol: 'AAPL' } } } },
  { id: 'crypto', label: 'Crypto price', goal: 'current price of bitcoin in US dollars', sample: 'bitcoin in USD', read: priced('1 bitcoin', 'USD'), routes: { 'coingecko:get:/simple/price': { query: { ids: 'bitcoin', vs_currencies: 'usd' } }, 'twelve-data:get:/price': { query: { symbol: 'BTC/USD' } } } },
  { id: 'search', label: 'Web search', goal: 'search the web for a question', sample: QUESTION, read: found, routes: { 'tavily:post:/search': { body: { query: QUESTION, max_results: 3 } }, 'exa:post:/search': { body: { query: QUESTION, numResults: 3 } } } },
  { id: 'companies', label: 'Company lookup', goal: 'look up a company by name', sample: 'Infosys', read: named, routes: { 'gleif:get:/lei-records': { query: { 'filter[fulltext]': 'Infosys', 'page[size]': '3' } }, 'companyenrich:get:/v2/companies/autocomplete': { query: { query: 'Infosys' } } } },
  { id: 'weather', label: 'Weather forecast', goal: 'weather forecast for a latitude and longitude', sample: 'Tokyo', routes: { 'open-meteo:get:/v1/forecast': null } },
  { id: 'place', label: 'Find a place', goal: 'find the coordinates of a place by its name', sample: 'Tokyo', routes: { 'open-meteo-geocoding:get:/v1/search': null } },
  { id: 'about', label: 'Encyclopedia', goal: 'encyclopedia summary of a topic', sample: 'Tokyo', routes: { 'wikipedia:get:/page/summary/{title}': null } },
  { id: 'research', label: 'Research papers', goal: 'search scholarly research papers', sample: 'Tokyo', routes: { 'openalex:get:/works': null } },
  { id: 'code', label: 'Code repositories', goal: 'search GitHub repositories by keyword', sample: 'Tokyo', routes: { 'github:get:/search/repositories': null } },
  { id: 'packages', label: 'Package vulnerabilities', goal: 'known vulnerabilities of an open source package', sample: 'lodash 4.17.20', read: weak, routes: { 'osv:post:/v1/query': { body: { package: { name: 'lodash', ecosystem: 'npm' }, version: '4.17.20' } } } }
]

// The one question the pilots fill their requests from.
export const FACTS = { place: 'Tokyo', home: 'INR', amount: 1000, grounded: [], spot: { name: 'Tokyo', country: 'Japan', countryCode: 'JP', lat: 35.6895, lon: 139.6917 } }

export const checkOf = (id) => CHECKS.find((check) => check.id === id) ?? null
