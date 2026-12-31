// What a developer can send a duck to check before an agent depends on it. Each goal is handed to Produck as it is.
// A check flies only the routes that answer its own question, so a service Produck ranks loosely is listed, not flown.
// A route set to null is asked by its pilot; any other value is the sample request itself.
const QUESTION = 'What is the population of Tokyo?'
export const CHECKS = [
  { id: 'rate', label: 'Currency rate', goal: 'currency exchange rate between two currencies', sample: '1,000 INR in JPY', routes: { 'frankfurter:get:/rates': null, 'twelve-data:get:/exchange_rate': null } },
  { id: 'stock', label: 'Stock quote', goal: 'stock quote for a ticker symbol', sample: 'AAPL', routes: { 'finnhub:get:/quote': { query: { symbol: 'AAPL' } }, 'twelve-data:get:/quote': { query: { symbol: 'AAPL' } }, 'twelve-data:get:/price': { query: { symbol: 'AAPL' } } } },
  { id: 'crypto', label: 'Crypto price', goal: 'current price of bitcoin in US dollars', sample: 'bitcoin in USD', routes: { 'coingecko:get:/simple/price': { query: { ids: 'bitcoin', vs_currencies: 'usd' } }, 'twelve-data:get:/price': { query: { symbol: 'BTC/USD' } } } },
  { id: 'search', label: 'Web search', goal: 'search the web for a question', sample: QUESTION, routes: { 'tavily:post:/search': { body: { query: QUESTION, max_results: 3 } }, 'exa:post:/search': { body: { query: QUESTION, numResults: 3 } } } },
  { id: 'companies', label: 'Company lookup', goal: 'look up a company by name', sample: 'Infosys', routes: { 'gleif:get:/lei-records': { query: { 'filter[fulltext]': 'Infosys', 'page[size]': '3' } }, 'companyenrich:get:/v2/companies/autocomplete': { query: { query: 'Infosys' } } } },
  { id: 'weather', label: 'Weather forecast', goal: 'weather forecast for a latitude and longitude', sample: 'Tokyo', routes: { 'open-meteo:get:/v1/forecast': null } },
  { id: 'place', label: 'Find a place', goal: 'find the coordinates of a place by its name', sample: 'Tokyo', routes: { 'open-meteo-geocoding:get:/v1/search': null } },
  { id: 'about', label: 'Encyclopedia', goal: 'encyclopedia summary of a topic', sample: 'Tokyo', routes: { 'wikipedia:get:/page/summary/{title}': null } },
  { id: 'research', label: 'Research papers', goal: 'search scholarly research papers', sample: 'Tokyo', routes: { 'openalex:get:/works': null } },
  { id: 'code', label: 'Code repositories', goal: 'search GitHub repositories by keyword', sample: 'Tokyo', routes: { 'github:get:/search/repositories': null } },
  { id: 'packages', label: 'Package vulnerabilities', goal: 'known vulnerabilities of an open source package', sample: 'lodash 4.17.20', routes: { 'osv:post:/v1/query': { body: { package: { name: 'lodash', ecosystem: 'npm' }, version: '4.17.20' } } } }
]

// The one question the pilots fill their requests from.
export const FACTS = { place: 'Tokyo', home: 'INR', amount: 1000, grounded: [], spot: { name: 'Tokyo', country: 'Japan', countryCode: 'JP', lat: 35.6895, lon: 139.6917 } }

export const checkOf = (id) => CHECKS.find((check) => check.id === id) ?? null
