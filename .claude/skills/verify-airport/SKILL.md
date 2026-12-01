---
name: verify-airport
description: Re-verify overdue facts for one airport in the Offline Airport dataset and write a change set with quotes and archived links. Use when asked to check, refresh, verify or update airport data, take a task from tasks/queue.json, or fix stale Wi-Fi, fares, hours or transport times for an airport code such as IST.
---

# Verify one airport

The rules are in `AGENTS.md`. Field meanings are in `data/AGENTS.md`. This is the order of work.

## 1. Pick the task
- Given an airport code: take its task from `tasks/queue.json`. Otherwise take the first one.
- If the file is older than a day, run `npm run queue` and leave the result out of your pull request.
- Read `data/airports/<IATA>/_meta.json` and only the category files the task names.
- Look in `patches/<IATA>/` for work that is already waiting. Do not repeat it.

## 2. Check each field
1. Start with the `sources` listed for the field. Then the official airport site, the operator, the airline.
2. Read robots.txt first. If it disallows the page, log `robots_disallow` and move on.
3. Fetch the page. If that fails, follow `references/failure-playbook.md`.
4. Find the words that answer the field. Copy them exactly, in the original language, 300 characters at most. **Do this before you think about the value.**
5. No such words? Log `no_information_found`. Change nothing.
6. Archive the page with Wayback Save Page Now and `if_not_archived_within=7d`. Keep within 3 captures a minute.
7. Compare the quote with the current value:

| The quote says | Write |
|---|---|
| The same | `confirm` |
| Something else, from a source at least as good | `set`, with `expect` |
| Something else, and another good source still says the old value | `add_alternate` |
| The place has closed or moved | `set_lifecycle` |
| A place that has no record | `add_record`, with a new id `<IATA>:<category>:<slug>` |

Two language models reading the same page are one source, not two.

## 3. Write the change set
One file: `patches/<IATA>/<YYYY-MM-DD>-<agent>.json`, in the shape shown in `AGENTS.md`. At most 25 records. Put every dead end in `attempts`.

## 4. Check it
```
npm run validate
npm run quote-check
```
Fix every `E_*`. Never change a quote to make it pass: fetch the page again, or drop the operation.

## 5. Hand it over
Open a pull request that contains the change set and nothing else. In the body, list what changed, what you could not find, and a note for each remaining `W_*`.
