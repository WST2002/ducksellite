# Ducksellite

**Send a duck first. A preflight check for the APIs your agent is about to depend on.**

![Ducksellite running a preflight check](docs/ducksellite.png)

## The problem

You are building an agent. It needs a stock quote, so you open the catalog, read the reply shape of a route, and write code against it. The catalog says the price is in a field named `c`. The live reply sends `current_price`. Your agent now reads nothing, and it does not crash: it just answers wrong, in front of a user.

The same happens with a service that is down today, one that needs a key you do not have, and two services that give different numbers for the same question. You find out after you depend on them.

## What Ducksellite does

Pick what your agent will depend on and send the ducks. In a few seconds you get a decision, not a report:

> **Depend on Twelve Data. Fall back to Finnhub, read by the field names it really sends: it answered the same question within 0.05%.**

- **Produck lists who can do the job.** Nothing is hardcoded: the services come from Produck's `search` at that moment.
- **Every service gets the same sample**, once, through Produck's `execute`.
- **Each live reply is held against the reply shape the catalog declares** for that route, field by field, by one generic comparer that knows nothing about any service.
- **Each reply is read for a usable answer**, and two answers to the same question are compared.
- **The decision card gives the order to use**: the route to depend on, the fallback, and what to avoid, with the reason. One click copies it.

A service that costs credits is flown only when you tick the box for it, and its reply is kept for half an hour, so the same check never spends twice.

## What one real run found

One run on 31 Dec 2026, every service flown once through Produck:

| Need | Sample | Decision | What the check caught |
|---|---|---|---|
| Stock quote | AAPL | Twelve Data, fall back to Finnhub | Finnhub's catalog entry declares `c, d, h, l, o, dp, pc`. The live reply sends `current_price, change, high_price…`: **0 of 7 declared fields**. The two prices agree within 0.05% |
| Company lookup | Infosys | GLEIF, fall back to CompanyEnrich | CompanyEnrich's catalog entry declares `items`, the live reply sends `companies`. GLEIF matches 20 of 20 declared fields |
| Currency rate | 1,000 INR in JPY | Frankfurter, fall back to Twelve Data | The two rates agree within 0.267%. Twelve Data sends `currency_pair` where the catalog declares `symbol` |
| Web search | What is the population of Tokyo? | Tavily, fall back to Exa | Tavily sends 11 of 16 declared fields. Exa's route declares no reply shape |
| Crypto price | bitcoin in USD | Twelve Data, fall back to CoinGecko | The two prices agree within 0.257% |

The replies of that run are kept in `test/live-replies.json`, and the tests run the checks on them.

## How it uses Produck

Ducksellite talks to the hosted Produck MCP router (`https://agentic.tryproduck.com/mcp`) with its two tools:

| Tool | Used for |
|---|---|
| `search` | Ask who can do the job, read each service's routes, their access (free, credits, own key) and the reply shape the catalog declares |
| `execute` | Fly each reachable route once with `produck.call`, all in parallel |

One check runs up to five services at once. Eleven needs are built in: currency rate, stock quote, crypto price, web search, company lookup, weather forecast, find a place, encyclopedia, research papers, code repositories, package vulnerabilities.

## Reliability

- A service Produck lists that has no route for the question is shown and **not flown**, with the reason. It can never be picked as a fallback.
- A service that needs its own key, or costs credits while paid flights are off, is shown and not flown, with the reason.
- A reply that arrives but holds no usable answer (a zero price, an empty result list, another company) is not sound.
- A service that fails, times out or is out of credits is named under "avoid", with the reason.
- Two answers more than 1% apart are not ranked: the card says to compare both first.
- A reply under other field names than the catalog declares is offered as a fallback only "read by its live field names", and the card lists both sets of names.
- Produck's ranking of routes changes between searches, so a route a check needs is also looked up by its own path.
- A busy router is asked once more; a call to a service is never sent twice when the first one may have gone through.
- One check has 45 seconds in all, and the count beside the flight log is every request that was really sent.
- Paid flights need two switches: the tick on the page and `ALLOW_PAID=1` on the server. Without the second, a public page cannot spend credits.

126 tests attack these paths, the web endpoint, the page server and the MCP server against a local server that speaks the Produck MCP protocol, so they run in seconds and use no credits:

```bash
npm test
```

## Run it

You need Node.js 20.12 or newer and a Produck API key from https://agentic.tryproduck.com/quickstart

```bash
git clone https://github.com/WST2002/ducksellite.git
cd ducksellite
```

Create a file named `.env` in that folder (the settings below can go in the same file or in the environment):

```
PRODUCK_API_KEY=your_key
ALLOW_PAID=1
```

Then:

```bash
npm start
```

Open http://localhost:4320

| Setting | What it does | Default |
|---|---|---|
| `ALLOW_PAID` | Set to `1` to let a check fly services that cost credits | not set |
| `PORT` | Port of the page | `4320` |
| `HOST` | Address the server listens on | `127.0.0.1` |
| `ASKS_PER_MINUTE` | Checks all visitors together may run in a minute (one visitor: 12 a minute and 150 a day) | `60` |
| `ASKS_PER_DAY` | Checks all visitors together may run in a day | `3000` |
| `PRODUCK_MCP_URL` | Address of the Produck MCP router | Produck's own |
| `TRUST_PROXY` | Set to `1` behind a proxy, so visitors are told apart by the address the proxy adds | not set |

There is nothing to install: the project has no dependencies besides the 3D library bundled in `web/vendor`.

## Let your agent send the duck

Ducksellite is also an MCP server over stdio, so a coding agent can run the check itself before it writes code against a route:

```json
{ "mcpServers": { "ducksellite": {
  "command": "node",
  "args": ["/path/to/ducksellite/mcp.js"]
} } }
```

The tool is `preflight`, with the fields `need` and `include_paid`. Its reply is the decision, the order to use, and what each service did:

```
Stock quote, sample: AAPL
Depend on Twelve Data. Fall back to Finnhub, read by the field names it really sends: it answered the same question within 0.05%.
Order to use:
1. twelve-data:get:/price
2. finnhub:get:/quote (read by its live field names, not the catalog ones)
```

A second tool, `ask_place`, answers questions about a city (weather, budget in local money, a short description) with the same find, fly and check steps.

## What is inside

| Path | What it holds |
|---|---|
| `lib/produck.js` | Client for the Produck MCP router |
| `lib/checks.js` | The eleven needs: the goal handed to Produck, the sample, and how a reply is read |
| `lib/contract.js` | Holds a live reply against a declared reply shape |
| `lib/agent.js` | Find services, fly them, compare, decide |
| `lib/pilots.js` | How to ask the routes that need a built request, and how to check their replies |
| `lib/env.js`, `lib/limit.js` | Reads the `.env` file; the caps on checks |
| `api/ask.js`, `server.js` | Streams the steps to the page as they happen |
| `web/` | Planet Duck, one duck per service, cards, decision and flight log |
| `mcp.js` | The MCP server for agents |
| `support/world.js`, `test/` | Local Produck stand-in, the kept real replies and the tests |

## Credits

Built for Quackathon 2026 on [Produck](https://agentic.tryproduck.com). 3D with [three.js](https://threejs.org) r170 (MIT, licence text in `web/vendor/LICENSE`). Land outline from [world-atlas](https://github.com/topojson/world-atlas) (ISC), made from Natural Earth.

MIT License.

Made by **Wageesha Tripathi** · [LinkedIn](https://www.linkedin.com/in/wst2002/) · [Email](mailto:tripathiwageesha2002@gmail.com) · [GitHub](https://github.com/WST2002)
