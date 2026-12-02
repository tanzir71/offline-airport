# Sources and licences

## This project
| What | Licence |
|---|---|
| Code | MIT, see [LICENSE](LICENSE) |
| Data in `data/`, and the packs built from it | ODbL 1.0, see [DATA_LICENSE](DATA_LICENSE) |

## Data
| What | Where it comes from |
|---|---|
| The airport list | [OurAirports](https://ourairports.com/data/) large airports with scheduled service, ranked by the latest yearly passenger count on [Wikidata](https://www.wikidata.org/) |
| Time zones | [tz-lookup](https://github.com/photostructure/tz-lookup), built from the OpenStreetMap time-zone boundaries |
| Toilets, ATMs, water, stations, gates | [OpenStreetMap](https://www.openstreetmap.org/copyright), read from [Overture Maps](https://docs.overturemaps.org/attribution/) release 2026-11-18.0 |
| Terminal buildings | Overture Maps buildings, which draw on OpenStreetMap and other open sources |
| Food, lounges, pharmacies, exchange desks | Overture Maps Places. Places that Foursquare alone contributed are left out. |
| Emergency numbers, plugs, voltage, currency | Wikidata |
| Wi-Fi, fares, last trains, desks | Official airport and operator pages, each with a quote and an archived copy |

Every fact carries its source in `evidence`. A fact read from an open dataset and not yet checked against an official page says so.

| Source | Licence | Credit |
|---|---|---|
| OpenStreetMap | ODbL 1.0 | © OpenStreetMap contributors |
| Overture Maps Foundation | ODbL 1.0 for data from OpenStreetMap; CDLA Permissive 2.0 for Places | Overture Maps Foundation |
| OurAirports | Public domain | Not required, given anyway |
| Wikidata | CC0 | Not required |
| tz-lookup | CC0 | Not required |
| Official airport, operator and airline pages | Facts only, with a short quote as evidence | The link in each record |

Not used: Google Maps, Apple Maps, HERE, Mapbox, Foursquare Places, Tripadvisor, or text from forums.

The tests run on made-up sample data in `tests/fixtures/data/`. It names real airports so that it looks like real data; its values, times, prices and quotes do not come from those sites.

## Photos on the landing page
From [Unsplash](https://unsplash.com/license), by Pedro Novales, Gilbert Ng, Valentin Lacoste, Luna Wang, Paul Green, JESHOOTS.COM and Clark Gu.

## Type and icons
| What | Licence |
|---|---|
| Albert Sans | SIL Open Font License 1.1 |
| Geist Mono | SIL Open Font License 1.1 |
| Phosphor Icons | MIT |

## Code that ships in the app
| Package | Licence |
|---|---|
| preact | MIT |
| idb | ISC |
| minisearch | MIT |
| qrcode-generator | MIT |
| @zxing/browser | MIT |
| @zxing/library | Apache 2.0 |
| workbox-precaching, workbox-routing | MIT |

The licences themselves are in each package under `node_modules/` after `npm ci`.

Not affiliated with any airport or airline.
