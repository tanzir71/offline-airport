# Offline Airport

What you need after landing, with no signal: cash, a SIM, Wi-Fi, the way into town, and where to wait if the last train has gone. A web app that works offline, a dataset of plain JSON files, and rules that let any agent help keep it fresh.

**The data covers 99 of the world's busiest airports.** Places come from OpenStreetMap and Overture Maps. Names are in English where the map or Wikidata has one. Where neither has one, the app says what the place is ("Japanese restaurant", "Station, Tokyo Monorail"). The local name is always kept as the sign shows it. Nothing is machine-translated. Wi-Fi, fares, last trains, SIM desks and cash are checked against official pages for Singapore, Istanbul, London Heathrow, Delhi and Beijing Capital so far. Where an official site blocks automated reading, the app says the fact is not checked yet. Every fact says where it came from and when it was checked. Signs on site come first.

- **No account, no server, no tracking.** Static files on GitHub Pages. What you save stays on your device.
- **Every fact has a date and a quote.** It turns from verified to aging to stale on its own.
- **You can fix it yourself**, share a fix by link or QR code, or hand the overdue list to an agent and review what it found.

## Run it
Needs Node 24.
```
npm ci
npm run dev
```
`npm run build` writes the site to `dist/`. `npm test` and `npm run e2e` check it.

## Make it your own
1. Fork the repository.
2. In the fork: **Settings, Pages, Source: GitHub Actions**.
3. **Actions**: enable workflows, then run **Pages** once.
4. Your copy is at `https://<you>.github.io/<repository>/`, and its links point at your fork.

Two more settings, if you want other people to send you reports:
- **Settings, Actions, General:** tick "Allow GitHub Actions to create and approve pull requests", so that a discovery issue can become a pull request.
- **Settings, Security:** turn on private vulnerability reporting, so that takedown requests can stay private.

Saved data belongs to a web address. Moving from one copy of the app to another means **Export** in the old one and **Import** in the new one.

## Let an agent check what is overdue
Point any coding agent at a clone and say "verify an airport". It reads [AGENTS.md](AGENTS.md), takes a task from [tasks/queue.json](tasks/queue.json), and writes one change set with quotes and archived links. A chat model with a browser can start from `llms.txt` on the site.

Run the agent that browses without any tokens. Its only output is a file.

## How a change gets in
| Step | What happens |
|---|---|
| Report | The app opens a pre-filled issue, or an agent opens a pull request |
| Check | Schema, airport boundary, vocabularies, evidence rules, nothing deleted, and every quote is looked up in its archived page |
| Merge | A person decides |
| Publish | `pages.yml` applies the change set, rebuilds the packs, deploys, then runs the offline test on the live site |

Pull requests made from issues are opened by a bot, so GitHub holds the checks until a maintainer approves them on the pull request. The change set was already validated before the pull request was made.

## Where the places come from
| Command | What it does |
|---|---|
| `npm run extract:airports` | Ranks airports by their latest Wikidata passenger count, joins OurAirports, writes `data/tier1.json` |
| `npm run extract:countries` | Country defaults from Wikidata |
| `npm run extract:overture` | Reads each airport from Overture's public GeoParquet files (range reads, no bulk download) into `.cache/` |
| `npm run extract:labels` | English Wikidata labels for the networks, operators and brands the map names: by Wikidata id, or by the one organisation or transport system labelled exactly as the sign ("東京モノレール" → Tokyo Monorail). The record cites Wikidata as a second source |
| `npm run extract:build` | Records and `_meta.json`. An id that exists is never touched |

Gaps:
- **Lima is missing.** Overture release 2026-11-18.0 has no outline for Jorge Chávez.
- **Not ranked:** Mumbai, Jeddah, Riyadh, Hanoi and Bali have no passenger count on Wikidata.
- **Not used:** places that only Foursquare supplies to Overture.
- **Signed only:** three operator names have no English source and stay as written: Guangzhou Metro's operating company and two banks at Moscow Sheremetyevo.

## Layout
| Path | |
|---|---|
| `index.html`, `src/landing/` | Landing page |
| `app/`, `src/app/`, `src/lib/` | The app |
| `data/`, `schema/` | The dataset and its format |
| `patches/`, `changelog/`, `tasks/` | Waiting, applied, due |
| `scripts/` | Builds and checks |
| `docs/` | The research behind it |

## Licences
Code: [MIT](LICENSE). Data: [ODbL 1.0](DATA_LICENSE). Sources and credits: [ATTRIBUTION.md](ATTRIBUTION.md). To have something removed: [TAKEDOWN.md](TAKEDOWN.md). Security: [SECURITY.md](SECURITY.md).

Not affiliated with any airport or airline.
