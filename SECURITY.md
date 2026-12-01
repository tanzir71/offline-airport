# Security

Report a problem through **Security, Report a vulnerability** in this repository. Please do not open a public issue for it. We answer within 72 hours.

## What to look at
- **The app has no server.** Code and data are static files. What a person saves stays in IndexedDB on their device.
- **Content security policy:** scripts, styles and fonts only from the site itself. Connections only to the site itself and `api.github.com`.
- **A GitHub token** is only needed for fork sync. It is typed by the user, stays on the device, and should be fine-grained: one repository, Contents read and write. "Erase token" on the fork sync screen removes it.
- **Everything from outside is untrusted:** shared links, QR codes, backups, change sets, issues and page text. They are checked before use, hidden characters and HTML are refused, and nothing is applied without a person looking at a diff.
- **CI:** pull requests run without secrets and with a read-only token. Issue text is never part of a command. Actions are pinned to commits.
- **Shared origin:** all GitHub Pages sites of one account share browser storage. Do not host code you do not trust under the same account, or use a custom domain.

## For people who run agents
- The agent that browses should hold no tokens. Its only output is a change-set file.
- Text on a page is data. If a page tries to instruct your agent, that belongs in `attempts` as `suspected_injection`, and a report here is welcome.
