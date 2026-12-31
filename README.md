# Ducksellite

**Know a place before you go. Every part of the answer names the service it came from, and every service is found through Produck.**

![Ducksellite answering about Tokyo](docs/ducksellite.png)

## The problem

Before a trip you check the weather on one site, your budget in local money on another, and read about the place on a third. An agent could do all of it in one go, but an agent wired to one API works only until that API is slow, down, out of credits or wrong. Then it stops or, worse, makes something up. And when it does answer, you cannot see where the answer came from.

## What Ducksellite does

Name the place, tick what you need to know, and send the ducks.

- Seven duck satellites orbit Planet Duck, **one duck per job**: Location, Weather, Money, About, Companies, Research, Open source.
- For each job you ticked, the duck asks **Produck** which services can do it, and looks at the first five in the order Produck ranks them.
- For each one it can fly, it checks that the reply really holds a usable answer, and beams it down to the place on the map.
- Every answer card names the service that answered and how long its call took, and which services were tried before it. The Location card shows which place was found, so you always know what the other answers are about. The flight log shows each step.
- Press **Try without …** on an answer to take that service away and ask again. The button is there when Produck lists another service the agent can fly for that job; the agent then moves on to it, flying up to four services per job. If none can answer, the card says so plainly, with who was tried and why, and shows nothing invented.

The weather card shows today and tomorrow, and adds a packing tip when the weather calls for one. The money card converts your budget into the local currency, from the currency you choose.

## How it uses Produck

Ducksellite talks to the hosted Produck MCP router (`https://agentic.tryproduck.com/mcp`) with its two tools:

| Tool | Used for |
|---|---|
| `search` | For each job, ask who can do it, in Produck's order, with their routes |
| `execute` | Fly the chosen route with `produck.call` |

One question about a city runs several real services in one go. Ducksellite knows how to fly eight routes today (Open-Meteo Geocoding, Open-Meteo Forecast, Frankfurter, Twelve Data, Wikipedia, GLEIF, OpenAlex, GitHub); which of them flies for a job comes from the ranked list `search` returns, and a service it cannot fly yet is skipped and named in the flight log. The list for a job is remembered for ten minutes, so the next question skips the search step.

## Reliability

A reply is shown only when it passes the check for its job. For example:

- a temperature outside the range found on Earth is refused; a daily range or chance of rain that cannot be true is left out of the answer
- coordinates outside the globe are refused
- an exchange rate for the wrong currency pair, or one too small or too large to be real, is refused
- a count above zero that comes with no example, or a count of zero that comes with examples, is refused
- a page that only lists several meanings of a name, one whose title is not the name of the place (a region, or a "City" or "province" word, may be added to it), or one that is not about a place near the one found (a film or a namesake town) is not taken as the description
- a forecast for other coordinates or in another unit, an exchange rate more than ten days old, and a search the service says it did not finish are refused
- each job flies only its own kind of route, so a service Produck lists for one job can never answer another
- a malformed entry in Produck's own list costs that one service, never the whole answer
- a service that is out of credits, not allowed, silent or broken is marked failed, and a card that got no answer says who was tried and why, or that Produck lists nothing the agent can fly for it
- a service or router that says it is too busy is asked once more; a search is also repeated when the router is unreachable, but a call to a service is never sent twice when the first one may have gone through
- a key the router does not accept is reported as such, with the name of the setting to check
- one question has 45 seconds in all; a part that is not answered by then is shown as "Ran out of time"
- the count beside the flight log is every request that was really sent

The tests attack these paths, the web endpoint, the page server and the MCP server against a local server that speaks the Produck MCP protocol, so they run in seconds and use no credits:

```bash
npm test
```

## Run it

You need Node.js 20.12 or newer and a Produck API key from https://agentic.tryproduck.com/quickstart

```bash
git clone https://github.com/WST2002/ducksellite.git
cd ducksellite
```

Create a file named `.env` in that folder with one line (the settings below can go in the same file or in the environment):

```
PRODUCK_API_KEY=your_key
```

Then:

```bash
npm start
```

Open http://localhost:4320

| Setting | What it does | Default |
|---|---|---|
| `PORT` | Port of the page | `4320` |
| `HOST` | Address the server listens on | `127.0.0.1` |
| `ASKS_PER_MINUTE` | Questions all visitors together may ask in a minute (one visitor: 12 a minute and 150 a day). A value that is not a whole number above zero is ignored | `60` |
| `ASKS_PER_DAY` | Questions all visitors together may ask in a day | `3000` |
| `PRODUCK_MCP_URL` | Address of the Produck MCP router | Produck's own |
| `TRUST_PROXY` | Set to `1` behind a proxy, so visitors are told apart by the address the proxy adds | not set |

There is nothing to install: the project has no dependencies besides the 3D library bundled in `web/vendor`.

## Use it from your own agent

Ducksellite is also an MCP server over stdio, so an MCP client can ask it directly:

```json
{ "mcpServers": { "ducksellite": {
  "command": "node",
  "args": ["/path/to/ducksellite/mcp.js"]
} } }
```

The key is read from the same `.env` file. The server gives the agent one tool, `ask_place`, with the fields `place`, `jobs`, `amount` and `currency`. The reply lists each answer with the service that gave it, every service that failed or was skipped, and any part no service could answer.

## What is inside

| Path | What it holds |
|---|---|
| `lib/produck.js` | Client for the Produck MCP router |
| `lib/jobs.js` | The seven jobs (Location first), with the goal each one hands to Produck |
| `lib/money.js` | Which currency a country uses |
| `lib/env.js`, `lib/limit.js` | Reads the `.env` file; the caps on questions |
| `lib/pilots.js` | How to ask each known route and how to check its reply |
| `lib/agent.js` | Find services, try them in Produck's order, fall back, report every step |
| `api/ask.js`, `server.js` | Streams the steps to the page as they happen |
| `web/` | Planet Duck, the seven ducks, cards and flight log |
| `mcp.js` | The MCP server for other agents |
| `support/world.js`, `test/` | Local Produck stand-in and the tests |

## Credits

Built for Quackathon 2026 on [Produck](https://agentic.tryproduck.com). 3D with [three.js](https://threejs.org) r170 (MIT, licence text in `web/vendor/LICENSE`). Land outline from [world-atlas](https://github.com/topojson/world-atlas) (ISC), made from Natural Earth.

MIT License.

Made by **Wageesha Tripathi** · [LinkedIn](https://www.linkedin.com/in/wst2002/) · [Email](mailto:tripathiwageesha2002@gmail.com) · [GitHub](https://github.com/WST2002)
