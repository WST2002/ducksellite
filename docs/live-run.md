# Live run against the Produck router

Run on 2026-12-31 10:15 UTC with `npm run live` (free services only). 11 checks, 20 requests to Produck, 0 failed.

| Need | Service | Route | Access | State | Declared fields found | Time | Answer, or why it stayed down |
|---|---|---|---|---|---|---|---|
| Currency rate | Frankfurter | `frankfurter:get:/rates` | free | verified | 4 of 5 | 893 ms | 1,000 INR = 1,737.9 JPY |
| Currency rate | Twelve Data | `twelve-data:get:/exchange_rate` | credits | not flown |  |  | it costs credits and paid flights are off |
| Currency rate | CoinGecko |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Currency rate | Finnhub |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Currency rate | DefiLlama |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Stock quote | Finnhub | `finnhub:get:/quote` | credits | not flown |  |  | it costs credits and paid flights are off |
| Stock quote | Twelve Data | `twelve-data:get:/price` | credits | not flown |  |  | it costs credits and paid flights are off |
| Stock quote | CoinGecko |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Stock quote | Qdrant |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Stock quote | Apollo |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Crypto price | CoinGecko | `coingecko:get:/simple/price` | free | unverified | not declared | 401 ms | 1 bitcoin = 50,901 USD |
| Crypto price | Finnhub |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Crypto price | Frankfurter |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Crypto price | Twelve Data | `twelve-data:get:/price` | credits | not flown |  |  | it costs credits and paid flights are off |
| Crypto price | National Weather Service |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Web search | Exa | `exa:post:/search` | credits | not flown |  |  | it costs credits and paid flights are off |
| Web search | Tavily | `tavily:post:/search` | credits | not flown |  |  | it costs credits and paid flights are off |
| Web search | Firecrawl |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Web search | Spotify Web API |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Web search | Perplexity |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Company lookup | Apollo |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Company lookup | GLEIF | `gleif:get:/lei-records` | free | verified | 20 of 20 | 990 ms | Found INFOSYS LIMITED EMPLOYEES GRATUITY FUND TRUST and 2 more |
| Company lookup | CompanyEnrich | `companyenrich:get:/v2/companies/autocomplete` | credits | not flown |  |  | it costs credits and paid flights are off |
| Company lookup | Finnhub |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Company lookup | CoinGecko |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Weather forecast | Open-Meteo Forecast | `open-meteo:get:/v1/forecast` | free | verified | 7 of 8 | 474 ms | 5.4°C now, 2.4° to 7.8° today, 98% chance of rain |
| Weather forecast | National Weather Service |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Weather forecast | Open-Meteo Geocoding |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Weather forecast | Qdrant |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Weather forecast | GraphHopper |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Find a place | Open-Meteo Geocoding | `open-meteo-geocoding:get:/v1/search` | free | verified | 10 of 10 | 1035 ms | Tokyo, Japan |
| Find a place | National Weather Service |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Find a place | GLEIF |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Find a place | Asana |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Find a place | CompanyEnrich |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Encyclopedia | Wikipedia | `wikipedia:get:/page/summary/{title}` | free | verified | 11 of 11 | 411 ms | Tokyo, officially the Tokyo Metropolis, is the capital and most populous city of Japan. The population of the city proper was over 14 million as of 2023. |
| Encyclopedia | Firecrawl |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Encyclopedia | Qdrant |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Encyclopedia | Notion |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Encyclopedia | Tavily |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Research papers | OpenAlex | `openalex:get:/works` | free | verified | 17 of 18 | 808 ms | 2,350,669 research papers mention this name, for example Multilingualism in Tokyo: A Look into the Linguistic Landscape |
| Research papers | Exa |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Research papers | Tavily |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Research papers | Firecrawl |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Research papers | Perplexity |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Code repositories | GitHub REST | `github:get:/search/repositories` | free | verified | 11 of 11 | 920 ms | 25,864 open source projects use this name, for example folke/tokyonight.nvim; Tokyo-Metro-Gov/covid19; nagix/mini-tokyo-3d |
| Code repositories | Firecrawl |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Code repositories | Tavily |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Code repositories | Spotify Web API |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Code repositories | Exa |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Package vulnerabilities | OSV | `osv:post:/v1/query` | free | verified | 7 of 9 | 652 ms |  |
| Package vulnerabilities | Together AI |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Package vulnerabilities | Perplexity |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Package vulnerabilities | Parallel |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
| Package vulnerabilities | Exa |  | other purpose | not flown |  |  | listed by Produck, but none of its routes answers this question |
