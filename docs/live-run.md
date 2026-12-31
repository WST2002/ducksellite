# Live run against the Produck router

Run on 2026-12-31 11:35 UTC with `npm run live` (free services only). 11 checks, 20 requests to Produck, 0 failed.

| Need | Service | Route | Access | State | Declared fields found | Time | Answer, or why it stayed down |
|---|---|---|---|---|---|---|---|
| Currency rate | Frankfurter | `frankfurter:get:/rates` | free | partial match | 4 of 5 | 412 ms | 1,000 INR = 1,737.9 JPY |
| Currency rate | Twelve Data | `twelve-data:get:/exchange_rate` | credits | not flown |  |  | it costs credits and paid flights are off |
| Currency rate | CoinGecko |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Currency rate | Finnhub |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Currency rate | DefiLlama |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Stock quote | Finnhub | `finnhub:get:/quote` | credits | not flown |  |  | it costs credits and paid flights are off |
| Stock quote | Twelve Data | `twelve-data:get:/price` | credits | not flown |  |  | it costs credits and paid flights are off |
| Stock quote | CoinGecko |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Stock quote | Qdrant |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Stock quote | Apollo |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Crypto price | CoinGecko | `coingecko:get:/simple/price` | free | unverified | not declared | 396 ms | 1 bitcoin = 51,026 USD |
| Crypto price | Finnhub |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Crypto price | Frankfurter |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Crypto price | Twelve Data | `twelve-data:get:/price` | credits | not flown |  |  | it costs credits and paid flights are off |
| Crypto price | National Weather Service |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Web search | Exa | `exa:post:/search` | credits | not flown |  |  | it costs credits and paid flights are off |
| Web search | Tavily | `tavily:post:/search` | credits | not flown |  |  | it costs credits and paid flights are off |
| Web search | Firecrawl |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Web search | Spotify Web API |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Web search | Perplexity |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Company lookup | Apollo |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Company lookup | GLEIF | `gleif:get:/lei-records` | free | verified | 20 of 20 | 1253 ms | Found INFOSYS LIMITED EMPLOYEES GRATUITY FUND TRUST and 2 more |
| Company lookup | CompanyEnrich | `companyenrich:get:/v2/companies/autocomplete` | credits | not flown |  |  | it costs credits and paid flights are off |
| Company lookup | Finnhub |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Company lookup | CoinGecko |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Weather forecast | Open-Meteo Forecast | `open-meteo:get:/v1/forecast` | free | partial match | 7 of 8 | 420 ms | 4.7°C now, 2.4° to 7.7° today, 96% chance of rain |
| Weather forecast | National Weather Service |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Weather forecast | Open-Meteo Geocoding |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Weather forecast | Qdrant |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Weather forecast | GraphHopper |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Find a place | Open-Meteo Geocoding | `open-meteo-geocoding:get:/v1/search` | free | verified | 10 of 10 | 1032 ms | Tokyo, Japan |
| Find a place | National Weather Service |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Find a place | GLEIF |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Find a place | Asana |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Find a place | CompanyEnrich |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Encyclopedia | Wikipedia | `wikipedia:get:/page/summary/{title}` | free | verified | 11 of 11 | 370 ms | Tokyo, officially the Tokyo Metropolis, is the capital and most populous city of Japan. The population of the city proper was over 14 million as of 2023. |
| Encyclopedia | Firecrawl |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Encyclopedia | Qdrant |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Encyclopedia | Notion |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Encyclopedia | Tavily |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Research papers | OpenAlex | `openalex:get:/works` | free | partial match | 17 of 18 | 1077 ms | 2,350,669 research papers mention this name, for example Multilingualism in Tokyo: A Look into the Linguistic Landscape |
| Research papers | Exa |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Research papers | Tavily |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Research papers | Firecrawl |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Research papers | Perplexity |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Code repositories | GitHub REST | `github:get:/search/repositories` | free | verified | 11 of 11 | 857 ms | 25,865 open source projects use this name, for example folke/tokyonight.nvim; Tokyo-Metro-Gov/covid19; nagix/mini-tokyo-3d |
| Code repositories | Firecrawl |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Code repositories | Tavily |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Code repositories | Spotify Web API |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Code repositories | Exa |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Package vulnerabilities | OSV | `osv:post:/v1/query` | free | partial match | 7 of 9 | 793 ms | 4 known vulnerabilities, first: GHSA-29mw-wpgm-hmr9 |
| Package vulnerabilities | Together AI |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Package vulnerabilities | Perplexity |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Package vulnerabilities | Parallel |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
| Package vulnerabilities | Exa |  | no sample request | not flown |  |  | Produck lists it for this need, but this check carries no sample request for any of its routes |
