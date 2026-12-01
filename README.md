# Offline Airport

What you need after landing, with no signal: cash, a SIM, Wi-Fi, the way into town, and where to wait if the last train has gone. A web app that works offline, a dataset of plain JSON files, and rules that let any agent help keep it fresh.

**Everything in `data/` is sample data for now.** Do not travel on it.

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
