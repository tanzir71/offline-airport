# The data

You do not edit this folder. Change sets in `patches/` are folded into it by `npm run apply`. The normative format is in `schema/`.

The places were read from OpenStreetMap and Overture Maps (`scripts/extract/`). A fact from OpenStreetMap is dated by the last edit of the map object; a place from Overture Places is `unverified` until someone checks it. `tier1.json` lists the airports and how they were picked. The made-up sample data the tests use lives in `tests/fixtures/data/`, and every sample record carries `"sample": true`.

## A record
One place, keyed by `<IATA>:<category>:<slug>`. The id never changes and is never removed.

| Key | Meaning |
|---|---|
| `lifecycle` | `active`, `closed` or `moved`. A closed place stays in the file. |
| `name` | The name in English, its `lang`, and `local` when the sign is in another language. With no English name from a source, `value` says what the place is ("Station, Chongqing Rail Transit") and `local` holds the name as signed. Never translate a name yourself: copy an English name from a source, or leave it to `local`. |
| `location` | `terminal`, `level`, `side` (`airside`, `landside`, `both`), `near` (a gate or landmark), `zone_text`, `geo` with its precision |
| `claims` | One entry per fact |
| `evidence` | What the claims rest on, keyed `ev1`, `ev2` |
| `attempts` | Failed or empty checks, newest last |

`terminal`, `level` and a gate in `near` must come from `_meta.json`. A gate means airside. `geo` must lie inside the airport boundary.

## A claim
| Key | Meaning |
|---|---|
| `value` | The fact. `null` means it is not known, or not applicable. |
| `status` | Below |
| `check_date` | The day someone last read it, `YYYY-MM-DD` |
| `evidence` | Keys into `evidence` |
| `alternates` | Other values that a source gives, each with its own evidence |

| Status | Meaning |
|---|---|
| `verified` | A quote supports it |
| `unverified` | Nobody has checked it |
| `stale` | Past its time-to-live. The app works this out from `check_date`, so you rarely need to set it. |
| `disputed` | Sources disagree. Needs at least one alternate. |
| `not_applicable` | Has no freshness, such as the password of a network that has none |

## Fields
| Field | Meaning | Example |
|---|---|---|
| `existence` | The place is there | `true` |
| `hours` | Opening hours as printed, local time | `"24 h"`, `"06:00 to 23:00"` |
| `summary` | One short line for a list | `"Several banks"` |
| `description` | A sentence or two for the detail page | |
| `price`, `fare`, `fees`, `rates` | What it costs, with the currency code | `"60 INR"` |
| `payment`, `access`, `operator`, `type` | Short text | `"Cash, UPI"` |
| `first_departure`, `last_departure` | Local time `HH:MM`, or words | `"00:30"` |
| `routes` | Stops or lines | |
| `step_free` | Step-free route | `"Yes"` |
| `baby_changing`, `working` | Yes or no | `true` |
| `dietary` | Diets served | `"Vegetarian, vegan"` |
| `id_needed` | Papers a desk asks for, in general terms | `"Passport"` |
| `overnight_rules` | Whether people may stay overnight | |
| `ablution`, `qibla` | Prayer room details | |
| `ssid` | Network name with its exact spelling | |
| `auth_type` | `open`, `captive_portal`, `wpa_personal`, `passpoint`, `eduroam` | |
| `access_methods` | Ways in. `requires_local_phone` matters most to a traveller without a local SIM. | |
| `cost`, `time_limit_minutes` | | `"free"`, `60` |
| `password` | Wi-Fi only. See below. | |

Use the fields a record already has. Confirming a field the record does not have is reported as `E_FIELD_UNKNOWN`.

## Evidence
| Method | Base confidence |
|---|---|
| `official_site`, `on_site_observation` | 0.90 |
| `official_app` | 0.85 |
| `airline_or_operator` | 0.80 |
| `osm` | 0.70 |
| `overture`, `wikidata` | 0.60 |
| `user_report`, `third_party_review` | 0.50 |
| `forum_or_social` | 0.30. A lead, never enough on its own. |

Confidence halves with every time-to-live that passes. When sources conflict, precedence runs official site, official app, operator, recent third party. Keep both values all the same.

`url` is the page you read. `archived_url` is its `web.archive.org` snapshot, taken within a week of `retrieved_at`. `quote` is verbatim, at most 300 characters, in the original language, with `quote_lang` and, if it is not English, `quote_translation`. `snippet` is the text around the quote. `oa:on-site` as `url` is for something a person saw.

## Time-to-live
Days per category and field are in `ttl.json`. `"*"` is the default. Verified up to half of it, aging up to all of it, then stale.

## Wi-Fi passwords
A value is stored only with `scope: "public_posted"` and evidence of the sign or page, and goes stale after 30 days. It lives in `data/secrets/<IATA>.wifi.json`, so that taking one down touches nothing else. Everything else stores how to get in, never what to type. See `TAKEDOWN.md`.

## Notices
`E_*` blocks a merge. `W_*` needs a note.

| Code | What to do |
|---|---|
| `E_EVIDENCE_MISSING_QUOTE` | Add the quote or drop the operation |
| `E_QUOTE_NOT_IN_SOURCE` | The quote is not in `snippet`. Copy it again. |
| `E_QUOTE_NOT_IN_ARCHIVE` | The quote is not on the snapshot. Archive again, or drop the operation. |
| `E_ARCHIVE_MISSING`, `E_ARCHIVE_UNREACHABLE` | Archive the page. If Wayback cannot, log the attempt and change nothing. |
| `E_ARCHIVE_OTHER_PAGE`, `E_ARCHIVE_DATE` | The snapshot is of another site or another time |
| `E_ARCHIVE_NOT_TEXT` | The snapshot is a PDF or an image. Find a page that can be read. |
| `E_EVIDENCE_OLDER` | Your source is older than the current check. Do not overwrite. |
| `E_LOCATION_*`, `E_GEO_OUTSIDE` | Use the values in `_meta.json` |
| `E_ID_DELETED`, `E_ID_UNKNOWN`, `E_ID_EXISTS` | Ids are permanent |
| `E_PASSWORD_*`, `E_WIFI_PRIVATE_NETWORK` | Remove it from the change set |
| `E_TEXT_HIDDEN_CHARS`, `E_TEXT_HTML` | Plain text only |
| `E_TOO_MANY_RECORDS`, `E_MORE_THAN_ONE_AIRPORT` | Split the change set |
| `W_EXPECT_MISMATCH` | The value moved on since your copy. Read it again. |
