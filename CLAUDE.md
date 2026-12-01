# Offline Airport — build rules

Building the app from HANDOVER.md. Work one phase per session: read only that phase's section, build it, run its exit check, commit, stop.

- Stack: Vite + TypeScript + Preact. No other UI framework, no CSS framework, no runtime third-party scripts or analytics.
- No backend. All data ships as static files on GitHub Pages; user data lives in IndexedDB.
- Design source of truth: Figma file `IYRluDE0T5TeKbzonXD4DN` (node IDs in HANDOVER.md). Use `get_screenshot` first; call `get_design_context` only for components or screens you are building now.
- Research: `Offline airport essentials app plan.md`. Read only the line ranges HANDOVER.md cites, never the whole file.
- Out of scope: visa, passport or personal documents (separate app). Wifi passwords only when the venue posts them publicly.
- Type: Albert Sans and Geist Mono, self-hosted. No serif, no italics.
- All places, prices, times and quotes in seed data are sample data and must be labelled as such in the UI.
- Commands: `npm run dev`, `npm run build`, `npm test`, `npm run e2e`, `npm run validate`.
- After the final phase, replace this file with one line: `@AGENTS.md`.
