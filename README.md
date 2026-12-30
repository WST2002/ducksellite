# Ducksellite

**Ask about any place on Earth and watch your agent pick the best service for every part of the answer.**

![Ducksellite answering a question about Tokyo](docs/ducksellite.png)

## The problem

An agent that is wired to one API works until that API is slow, down, out of credits or simply wrong. Then it either stops or, worse, makes something up. And when it does answer, you cannot see where the answer came from.

## What Ducksellite does

Type a question such as *"Will it rain in Tokyo and what is 50,000 worth there?"*

- Seven duck satellites orbit Planet Duck, **one duck per job**: Location, Weather, Money, About, Companies, Research, Open source.
- For each job in your question, the duck asks **Produck** which services can do it, ranked best first. Which service flies is decided by that answer at the moment you ask.
- It flies the best service, checks that the reply really holds a usable answer, and beams it down to the place on the map.
- Every card names the service that answered and how long it took. The flight log shows each step.
- Press **Ground … and ask again** on any card to take that service away. The agent moves on through the services Produck ranked, up to four flights per job. If none can answer, it says so plainly and shows nothing invented.

The weather card also tells you what to pack. The money card converts the amount you typed: write `50k`, `5 lakh` or `$500`; an amount without a sign is read as Indian rupees.

## How it uses Produck

Ducksellite talks to the hosted Produck MCP router (`https://agentic.tryproduck.com/mcp`) with its two tools:

| Tool | Used for |
|---|---|
| `search` | For each job, ask who can do it, ranked best first, with their routes |
| `execute` | Fly the chosen route with `produck.call` |

One question about a city runs several real services in one go. Ducksellite knows how to fly eight routes today (Open-Meteo Geocoding, Open-Meteo Forecast, Frankfurter, Twelve Data, Wikipedia, GLEIF, OpenAlex, GitHub); which of them flies for a job comes from `search` at the moment it is needed, and a service it cannot fly yet is skipped and named in the flight log. The list of services for a job is remembered for ten minutes, so the next question skips the search step.

## Reliability

A reply is shown only when it passes the check for its job. For example:

- a temperature outside the range found on Earth is refused, and so is a daily low above the daily high or a chance of rain outside 0 to 100
- coordinates outside the globe are refused
- an exchange rate for the wrong currency pair, or zero or below, is refused
- a disambiguation page is not taken as the description of a place
- a malformed entry in Produck's own list costs that one service, never the whole answer
- a service that is out of credits, not allowed, too busy, silent or broken is marked failed, with the reason in the flight log

The tests attack these paths, the web endpoint and the MCP server against a local server that speaks the Produck MCP protocol, so they run in seconds and use no credits:

```bash
npm test
```

## Run it

You need Node.js 20.6 or newer and a Produck API key from https://agentic.tryproduck.com/quickstart

```bash
git clone https://github.com/WST2002/ducksellite.git
cd ducksellite
echo "PRODUCK_API_KEY=your_key" > .env
npm start
```

Open http://localhost:4320

There is nothing to install: the project has no dependencies besides the 3D library bundled in `web/vendor`.

## Use it from your own agent

Ducksellite is also an MCP server, so any MCP client can ask it directly:

```json
{ "mcpServers": { "ducksellite": {
  "command": "node",
  "args": ["--env-file=.env", "mcp.js"],
  "cwd": "/path/to/ducksellite"
} } }
```

It gives the agent one tool, `ask_place`. The reply lists each answer with the service that gave it, every service that failed or was skipped, and any part no service could answer.

## What is inside

| Path | What it holds |
|---|---|
| `lib/produck.js` | Client for the Produck MCP router |
| `lib/jobs.js` | The seven jobs and the goal each one hands to Produck |
| `lib/pilots.js` | How to ask each known route and how to check its reply |
| `lib/agent.js` | Find services, fly the best, fall back, report every step |
| `api/ask.js`, `server.js` | Streams the steps to the page as they happen |
| `web/` | Planet Duck, the seven ducks, cards and flight log |
| `mcp.js` | The MCP server for other agents |
| `support/world.js`, `test/` | Local Produck stand-in and the tests |

## Credits

Built for Quackathon 2026 on [Produck](https://agentic.tryproduck.com). 3D with [three.js](https://threejs.org) (MIT). Land outline from [world-atlas](https://github.com/topojson/world-atlas) (ISC), made from Natural Earth.

MIT License.

Made by **Wageesha Tripathi** · [LinkedIn](https://www.linkedin.com/in/wst2002/) · [Email](mailto:tripathiwageesha2002@gmail.com) · [GitHub](https://github.com/WST2002)
