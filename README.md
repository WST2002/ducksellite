# Ducksellite

**Send a duck first. A preflight check for the APIs your agent is about to depend on.**

**Try it:** https://ducksellite.vercel.app

> [!IMPORTANT]
> **Paid checks are on for judging.** On the public page, tick "Also fly services that cost credits" to test both services of a need with a real call. **Each visitor can run 50 checks a day**: this cap keeps the credits from running out while judging is on. A paid reply is kept for 30 minutes, so the same check is not paid for twice. "See the recorded real run" shows the same comparison without sending anything.

![Ducksellite: the catalog says one thing, the real reply says another. Send a duck first.](docs/poster.png)

## The problem

An agent picks an API by reading its catalog entry. The entry says which fields the reply has, and the agent's code is written for those fields.

Sometimes the real reply uses other names.

It happened to us while building this. Our agent needed a currency rate. The catalog said the reply has a field called `symbol`. The real reply sent `currency_pair`. The call succeeded, the code was correct for the catalog, and the agent still had no answer. No error said where to look.

The difference is one field name. The effect is an agent that returns nothing.

It was not one route. In one real run, 7 routes had a reply shape in the catalog, and only 2 replies matched it in full.

So now we send a duck first.

## What Ducksellite does

![Ducksellite running a preflight check](docs/ducksellite.png)

Pick what your agent needs and send the ducks. A few seconds later you get a decision, not a report:

> **Use Twelve Data first. Fall back to Finnhub, read by the field names it really sends: it answered the same question within 0.05%.**

1. **Produck lists who can do the job.** Which services exist is not hardcoded: Produck's `search` lists them when you ask. Ducksellite carries a sample request for 16 routes; a listed service without one is shown with that reason, and not tested.
2. **Each service with a sample request gets the same sample question**, once, through Produck's `execute`.
3. **Each live reply is compared with what the catalog says** that route returns, field by field. One generic comparer does this for every service.
4. **Each reply is read for a real answer**, and two prices or rates for the same question are compared.
5. **You get the order to use**: the service to depend on, the backup, and what to avoid, each with its reason. One click copies it.

Every tested service ends in one of five states:

| State | What it means |
|---|---|
| Verified | The reply has every field the catalog declares, and answers the sample |
| Partial match | The reply answers the sample, but some declared fields are not in it |
| Schema mismatch | The reply answers the sample, but fewer than half of the declared fields are in it, or one has another type |
| Unverified | The reply answers the sample, but the catalog does not say what the reply looks like |
| Failed | The call failed, or the reply held no usable answer |

**Your own route too.** The eleven needs are a quick start. Open "Or test a route of your own", write any route the way Produck names it and the request you plan to send, and Ducksellite looks the route up in the catalog, sends your request once and compares the reply with what the catalog declares. If the catalog says the route needs an input your request does not have, it tells you which one before anything is sent.

A service that costs credits is tested only when you tick the box for it, and its reply is kept for half an hour, so the same check is not paid for again within that half hour.

## What one real run found

One run on 31 Dec 2026: for five needs, two services each, every one tested once through Produck. The table shows what the catalog says next to what the live reply sent. Ducksellite does not assume the catalog is wrong or the live reply is wrong: it reports the difference, so you can look before you depend on it.

| Need | Sample | Decision | What the check caught |
|---|---|---|---|
| Stock quote | AAPL | Twelve Data, fall back to Finnhub | Finnhub's catalog entry declares `c, d, h, l, o, dp, pc`. The live reply sends `current_price, change, high_price…`: **0 of 7 declared fields**. The two prices agree within 0.05% |
| Company lookup | Infosys | GLEIF, fall back to CompanyEnrich | CompanyEnrich's catalog entry declares `items`, the live reply sends `companies`. GLEIF matches 20 of 20 declared fields |
| Currency rate | 1,000 INR in JPY | Frankfurter, fall back to Twelve Data | The two rates agree within 0.267%. Twelve Data sends `currency_pair` where the catalog declares `symbol`: a partial match, and the reply that broke our own agent |
| Web search | What is the population of Tokyo? | Tavily, fall back to Exa | Tavily sends 11 of 16 declared fields. Exa's route declares no reply shape |
| Crypto price | bitcoin in USD | Twelve Data, fall back to CoinGecko | The two prices agree within 0.257% |

**See it without spending.** That run is kept in `data/recorded-run.json`: the real replies (long texts shortened), and the reply shapes the catalog declared that day. The button "See the recorded real run" on the page judges it again with the same code that judges a live check, and sends nothing.

The replies of that run are kept in `test/live-replies.json` (long texts shortened), with the reply shapes the catalog declared that day in `test/live-shapes.json`. A test recomputes every number in this table from those two files.

## How it uses Produck

Ducksellite talks to the hosted Produck MCP router (`https://agentic.tryproduck.com/mcp`) with its two tools:

| Tool | Used for |
|---|---|
| `search` | Ask who can do the job, read each service's routes, their access (free, credits, own key) and the reply shape the catalog declares |
| `execute` | Fly each reachable route once with `produck.call`, all in parallel |

Produck lists up to five services for a need; the ones Ducksellite has a sample request for are tested at the same time. Eleven needs are built in: currency rate, stock quote, crypto price, web search, company lookup, weather forecast, find a place, encyclopedia, research papers, code repositories, package vulnerabilities.

## Reliability

- A service Produck lists that has no route for the question is shown and **not flown**, with the reason. It can never be picked as a fallback.
- A service that needs its own key, or costs credits while paid flights are off, is shown and not flown, with the reason.
- A reply that arrives but holds no usable answer (a zero price, an empty result list, another company) is not sound.
- A service that fails, times out or is out of credits is named under "avoid", with the reason.
- Two answers more than 1% apart get no order: the card says to compare both first.
- The decision says why each service got its place, and how the order is chosen. It also says what one test cannot prove: that the service will be up tomorrow.
- A reply under other field names than the catalog declares is offered as a fallback only "read by its live field names", and the card lists both sets of names.
- Produck's ranking of routes changes between searches, so a route a check needs is also looked up by its own path.
- A busy router is asked once more; a call to a service is never sent twice when the first one may have gone through.
- One check has 45 seconds in all, and the count beside the flight log is every request that was really sent.
- Paid flights need two switches: the tick on the page and `ALLOW_PAID=1` on the server. Without the second, a public page cannot spend credits.

107 tests run the checks, the web endpoint, the page server and the MCP server against a local server that speaks the Produck MCP protocol, so they run in seconds and use no credits:

```bash
npm test
```

The same checks also run against the real Produck router, free services only, and stop with an error if any check does not end in a decision or a wrong key is not reported as one:

```bash
npm run live
```

The last run is written to [docs/live-run.md](docs/live-run.md): 9 of the 11 needs have a free service, and each of those was tested and ended in an order; the 2 whose services all cost credits said so and tested nothing; a wrong key was reported as a wrong key. 20 requests in all.

## Run it

You need Node.js 20.12 or newer. The page opens and the recorded real run plays without a key. For live checks you need a Produck API key from https://agentic.tryproduck.com/quickstart

Today Produck lists one free service for each need; the second one costs credits. That is why a live comparison of two services needs the paid box, and why the recorded run is there to show one without spending.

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
| `ASKS_PER_VISITOR_DAY` | Checks one visitor may run in a day (the public page sets `50`) | `150` |
| `ASKS_PER_MINUTE` | Checks all visitors together may run in a minute (one visitor: 12 a minute) | `60` |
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

The tool is `preflight`, with the fields `need` and `include_paid`, or `route` and `request` for a route of your own. Its reply is the decision, the order to use, the reason for each place, and what each service did. It starts like this:

```
Stock quote, sample: AAPL
Use Twelve Data first. Fall back to Finnhub, read by the field names it really sends: it answered the same question within 0.05%.
Order to use:
1. twelve-data:get:/price
2. finnhub:get:/quote (read by its live field names, not the catalog ones)
```

## Why a small check makes a big difference

What Ducksellite looks for is small: one field under another name, one missing input, two prices a little apart. It is easy to miss, because nothing fails loudly. The call succeeds and the code runs.

| Without the check | With one duck |
|---|---|
| The call succeeds | You see which field the real reply sends |
| Your agent reads the field the catalog names | You know it in seconds |
| It returns nothing | Before you write the code |
| No error tells you why | And you get a fallback that was tested too |

What changes for someone building an agent:

- **You find the gap before you write code, not after.** One check takes a few seconds and names the exact field.
- **You get a decision, not a report.** Which service to use first, which one to fall back to and what to avoid, as text and as data your agent can read.
- **The fallback is tested with the same question.** When the first service fails, your agent moves to one that gave the same answer. In the stock run the two prices were within 0.05%.
- **Your agent can run the check itself.** `preflight` is an MCP tool, so a coding agent can call it before it writes code against a route.
- **It works for any route in Produck's catalog**, not only the eleven built-in needs.
- **It is careful with credits.** Free services are tested for free, a paid one only when you tick the box, and the recorded run shows a full comparison without sending anything.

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
| `lib/money.js` | Which currency a country uses, for the currency sample |
| `data/recorded-run.json` | The recorded real run the page can show again |
| `live/run.mjs`, `docs/live-run.md` | The run against the real router, and what it saw |

## Credits

Built for Quackathon 2026 on [Produck](https://agentic.tryproduck.com). 3D with [three.js](https://threejs.org) r170 (MIT, licence text in `web/vendor/LICENSE`). Land outline from [world-atlas](https://github.com/topojson/world-atlas) (ISC), made from Natural Earth.

MIT License.

Made by **Wageesha Tripathi** · [LinkedIn](https://www.linkedin.com/in/wst2002/) · [Email](mailto:tripathiwageesha2002@gmail.com) · [GitHub](https://github.com/WST2002)
