# Offline Airport — build handover

Offline-first, backend-free airport essentials app (PWA for iOS, Android, Windows, macOS, Linux) plus a landing page, hosted on GitHub Pages. A traveller downloads airport packs before flying and gets connect / pay / ride answers, toilets, water, prayer rooms, food and wifi fully offline. Every fact shows its source and age. Users edit locally, back up, share discoveries without a server, and can hand data to their own LLM agent or sync to their fork.

## Sources

- **Figma:** https://www.figma.com/design/IYRluDE0T5TeKbzonXD4DN/Offline-Airport. Connect the Figma MCP once: `claude mcp add --transport http figma https://mcp.figma.com/mcp`.
- **Research** (`Offline airport essentials app plan.md`), by line range:
  - Schema and record example: L89–206
  - Repo layout and AGENTS.md text: L207–383
  - PWA, storage, shards, backup, fork sync: L384–416
  - Wifi policy: L417–461
  - Sharing layers and wifi loop: L462–502
  - Traveller needs: L503–533
  - Roadmap: L565–573
  - Device tests: L574–594

### Figma map

**Foundations page (4:2)**
- Variables: collection "OA Color", modes Day and Night. Pull them with `get_variable_defs` on 4:2.
- Text styles: Albert Sans (Display, Heading, Body, Label, Overline, Sign), Geist Mono (Mono, Code, Board).
- Components:
  - Logo 22:49 (Tone Ink/Ivory)
  - App icon 38:1729
  - Freshness 5:531 (Verified / Aging / Stale / Unverified / Disputed)
  - Location sign 5:535
  - Icon tile 5:545
  - Button 5:572
  - Chip 5:579
  - Data status 5:595
  - Check row 5:610
  - Place row 5:614
  - Status bar 5:635 (mockup only, don't build)
  - Tab bar 5:712
  - Desktop sidebar 11:860

**Mobile, 390 wide (4:3)**
- M01 Welcome / install first: 6:14
- M02 Pick airports: 6:70
- M03 Download + verify: 6:174
- M04 Trips home: 7:45
- M05 Arrival card: 7:161
- M06 Before you fly: 7:536
- M07 Late arrival / night plan: 7:621
- M08 Find + captive portal: 8:309
- M09 Wifi detail: 8:922
- M10 Evidence sheet: 8:1042
- M11 Add discovery: 9:523
- M12 Share outbox: 9:662
- M13 QR to friend: 9:847
- M14 Show to driver: 9:1308
- M15 Your data: 10:601
- M16 Hand to my agent: 10:771
- M17 Review agent changes: 10:848
- M18 Sync with fork: 10:948

**Desktop, 1440 wide (4:4)**
- D01 Airport workspace: 11:863
- D02 Review agent change set: 12:256

**Landing (4:5):** Landing v2, 24:322

**Split-flap board:** each cell is a clipped flap holding a reel of 4 glyphs (final glyph first, then 3 random), a sheen and a 1 px hinge. Animate the reel's translateY in 3 steps, about 70 ms each, with a staggered start per cell. Honour `prefers-reduced-motion`.

## Architecture

```text
/            landing (static, no SW)
/app/        PWA, scope /app/, hash routes (#/airport/IST); share payloads use #d=<deflated base64url>
/data/       index.json, manifest.json (no-store), airports/{IATA}.{sha8}.json, country/{ISO2}.json
```

- **Storage:**
  - Cache Storage: app shell and hashed shards.
  - IndexedDB (`idb`): stores `records`, `overlay` (user edits with baseHash and updatedAt), `outbox`, `trips`, `settings`, `keys`.
  - Call `navigator.storage.persist()` after install.
- **Download:**
  - A foreground loop fetches each shard, checks its SHA-256 with WebCrypto against manifest.json, then writes it.
  - The old pack version stays until the new one verifies.
- **Connectivity:**
  - Never trust `navigator.onLine`.
  - Confirm with a fetch of `/data/manifest.json` and validate the JSON body (captive portals return 200 HTML).
  - Render local data first; navigations are cache-first.
- **Search:** MiniSearch in a Web Worker over records + overlay.
- **Freshness:** `status = f(check_date, ttl[category][field], disputes)`, giving Verified, Aging (> TTL/2), Stale (> TTL), Unverified or Disputed. TTL table lives in `data/ttl.json`.
- **Deps budget:** about 150 KB gz JS for the shell. Lazy-load the QR scanner (BarcodeDetector first, `@zxing/browser` fallback).
- **Security:** strict CSP meta tag, no third-party origins except api.github.com and github.com links.

## Phases

One session per phase. Each phase ends with its exit check passing and a commit.

### P1 · Scaffold, tokens, components

- Vite + Preact + TS; vite-plugin-pwa (injectManifest); Vitest; Playwright.
- Generate `src/styles/tokens.css` from the Figma variables (Day and Night via `prefers-color-scheme` plus a manual toggle).
- Self-host the fonts (@fontsource/albert-sans, @fontsource/geist-mono).
- Build every Foundations component listed above, plus the split-flap Board, on a `#/dev` gallery route.
- Move the research report to `docs/research-plan.md` (line refs unchanged).

**Exit:** `npm run build` is clean, and the gallery matches Figma screenshots side by side.

### P2 · Data contracts and seed packs

- JSON Schemas in `schema/` (record, changeset, airport-meta, country) following L89–206. Records are keyed by ID with per-claim value / status / check_date / evidence, plus `lifecycle`.
- `data/ttl.json`, `data/airports/<IATA>/_meta.json` and `<category>.json` for 5 pilot airports: SIN, IST, LHR, DEL, PEK.
- Categories:
  - atm, sim_kiosk, toilet, taxi, metro, bus, currency_exchange, prayer_room, restaurant, water, wifi_network
  - also: lounge, shower, pharmacy, luggage_storage, charging, rest_zone
- Use the Figma sample content; every seed record carries `"sample": true`.
- `data/country/<ISO2>.json`: emergency numbers, plugs, SIM rules, ride-hailing, tipping.
- `scripts/validate.ts` (Ajv) and `scripts/build-packs.ts` (writes `public/data/` index, manifest and hashed shards).

**Exit:** `npm run validate` passes, and freshness has unit tests.

### P3 · Offline engine

- Service worker, download-and-verify loop, the IndexedDB stores, connectivity check, search worker, and the overlay merge (user edits win and keep their baseHash).

**Exit:** Playwright test runs: open app → download IST → go offline → reload → search "water" returns results. A simulated portal response (200 HTML for manifest) doesn't corrupt the cache.

### P4 · Mobile app

- Build M01–M18 in order, with the Tab bar pinned to the bottom.
- M05 arrival card shows connect / pay / ride first.
- M07 shows a split-flap countdown to the last train.
- M14 shows the destination full-screen in the local script.
- M10 evidence sheet opens from any freshness pill.

**Exit:** each screen is checked against its Figma screenshot at 390 px.

### P5 · Desktop

- At ≥ 1024 px: sidebar, airport workspace with the animated arrival strip, and a detail pane (D01).
- D02 change-set review: per-field diff with accept/reject, evidence links, and a quote check (the quoted text must appear in the cached source snippet).

**Exit:** both screens match Figma at 1440 px, and layouts reflow cleanly between 390 and 1440.

### P6 · Share, backup, agents, fork

- **Outbox:** UUID, month-level timestamp, Ed25519 signature (WebCrypto, non-extractable key). Flushes on open, on visibility and from a "Send N pending" button.
- **Person-to-person:** single QR (`qrcode-generator`), `#d=` fragment links, Web Share, and import of both.
- **Public path:** a pre-filled GitHub issue-form URL (`issues/new?template=discovery.yml&...`).
- **Wifi capture** follows L417–461: classify as posted / customer / personal; personal is refused; no per-user secrets.
- **Backup:** export (Blob download or `navigator.share` files) and import with per-field keep-mine / take-theirs.
- **Hand to agent (M16):** a zip-free JSON bundle (records + overlay + AGENTS brief excerpt), plus import of an agent `changeset.json` for review (M17 / D02).
- **Fork sync (M18):** fine-grained token, used only with the Contents API and the file sha, writing `edits/<deviceId>.json`. Add an "erase token" control.

**Exit:** backup round-trips between two browser profiles offline, a QR / fragment discovery imports on a second profile, and a change set applies.

### P7 · Landing page

- Build `/` from 24:322 as static HTML/CSS plus a tiny script for the flap motion.
- Download the photos from Figma (`download_assets`) and optimise them to AVIF/WebP.
- Keep the Unsplash credits in the footer.
- "Open the app" links to `/app/`.

**Exit:** Lighthouse performance ≥ 90 and accessibility ≥ 95.

### P8 · Repo, CI, deploy

- `AGENTS.md` (from L253–317), `data/AGENTS.md`, `.claude/skills/verify-airport/SKILL.md`.
- `.github/ISSUE_TEMPLATE/` (discovery.yml, correction.yml, takedown.yml).
- Workflows: `validate.yml` (schema + quote check on PRs), `ingest-issue.yml` (stefanbuck/github-issue-parser → PR), `pages.yml` (build → upload-pages-artifact).
- `llms.txt`.
- `LICENSE` (MIT), `DATA_LICENSE` (ODbL), `ATTRIBUTION.md`, `TAKEDOWN.md`.
- Set `CLAUDE.md` to `@AGENTS.md`.

**Exit:** Pages deploys green, the app installs from the live URL, and the P3 offline test passes against production.

## Later (not in this build)

- Scaled extraction (Overture / OSM SQL) to 100 → 1,153 airports.
- Nostr ingest and OSM edits.
- PMTiles offline maps.
- Capacitor APK and Tauri desktop builds.
- See the roadmap at L565–573.
