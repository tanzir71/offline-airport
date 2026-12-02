/* Data contracts. JSON Schemas in /schema are the normative form. */
export const CATEGORIES = [
  'atm', 'sim_kiosk', 'toilet', 'taxi', 'metro', 'bus', 'currency_exchange', 'prayer_room', 'restaurant', 'water',
  'wifi_network', 'lounge', 'shower', 'pharmacy', 'luggage_storage', 'charging', 'rest_zone',
] as const;
export type Category = (typeof CATEGORIES)[number];

export type ClaimStatus = 'verified' | 'unverified' | 'stale' | 'disputed' | 'not_applicable';
export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

export interface Alternate { value: Json; rank: 'preferred' | 'normal' | 'deprecated'; evidence: string[] }
export interface Claim {
  value: Json;
  rank?: 'preferred' | 'normal' | 'deprecated';
  status: ClaimStatus;
  alternates?: Alternate[];
  check_date: string | null;
  evidence: string[];
  /* wifi password only */
  scope?: 'none' | 'public_posted' | 'customer';
  credential_source?: string[];
  expected_rotation?: string;
}

export type EvidenceMethod =
  | 'on_site_observation' | 'official_site' | 'official_app' | 'airline_or_operator' | 'osm' | 'overture' | 'wikidata' | 'user_report' | 'third_party_review' | 'forum_or_social';

export interface Evidence {
  url: string;
  archived_url: string | null;
  archive_status?: 'ok' | 'failed' | 'not_archived';
  retrieved_at: string;
  quote: string | null;
  quote_lang?: string;
  /** Cached source text. The quote check asserts the quote appears in it. */
  snippet?: string;
  method: EvidenceMethod;
  verifier: { kind: 'agent' | 'person' | 'crowd'; name: string; run?: string };
  sample?: boolean;
}

export interface Location {
  terminal: string | null;
  level: string | null;
  side: 'airside' | 'landside' | 'both' | null;
  near: string | null;
  zone_text: string | null;
  geo: { lat: number; lon: number; precision_m: number } | null;
  confidence?: 'low' | 'high';
}

export interface Attempt { field: string; url: string; outcome: string; ts: string }

export interface AirportRecord {
  id: string;
  airport: string;
  category: Category;
  lifecycle: 'active' | 'closed' | 'moved';
  superseded_by?: string;
  sample?: boolean;
  name: { value: string; lang: string; local?: string };
  location: Location;
  claims: Record<string, Claim>;
  safety?: {
    verification: 'official' | 'venue_signage' | 'crowd_reported';
    expected_portal_domain: string | null;
    portal_asks_for: string[];
    lookalike_ssids_reported: string[];
    note?: string;
  };
  steps?: { text: string; where?: string }[];
  evidence: Record<string, Evidence>;
  attempts?: Attempt[];
  history_ref?: string;
}

export interface FieldRef { record_id: string; field: string }
export interface ArrivalStep {
  kind: 'connect' | 'pay' | 'ride';
  title: string;
  text: string;
  title_wide?: string;
  text_wide?: string;
  short: string;
  where: string;
  where_wide?: string;
  warning: string;
  warning_short?: string;
  refs: FieldRef[];
  disputed_label?: string;
}
export interface AirportMeta {
  iata: string;
  name: string;
  short_name: string;
  city: string;
  country: string;
  tz: string;
  sample?: boolean;
  terminals: string[];
  levels: string[];
  gates: string[];
  bbox: [number, number, number, number];
  same_city: { iata: string; name: string }[];
  /** Only for airports whose arrival facts someone has checked. */
  arrival_card?: { subtitle: string; steps: ArrivalStep[] };
  night_plan?: {
    after: string;
    headline: string;
    last_train: { line: string; ref: FieldRef; allow_minutes: number } | null;
    alternatives: { record_id: string; title: string; text: string }[];
    open_all_night: string[];
  };
  nearest?: string[];
}

export interface CountryPack {
  iso2: string;
  name: string;
  demonym: string;
  sample?: boolean;
  currency: string;
  language: { code: string; name: string; dir: 'ltr' | 'rtl' };
  essentials: string;
  claims: Record<string, Claim>;
  phrases: { id: 'take_me' | 'meter'; text: string; en: string }[];
  evidence: Record<string, Evidence>;
}

export interface AirportPack { schema: 'airport-pack/v1'; meta: AirportMeta; records: Record<string, AirportRecord> }

export interface ManifestFile { path: string; sha256: string; bytes: number }
export interface Manifest {
  schema: 'oa-manifest/v1';
  generated: string;
  sample: boolean;
  airports: Record<string, ManifestFile & { records: number; country: string }>;
  countries: Record<string, ManifestFile>;
  reference: Record<string, ManifestFile>;
}
export interface IndexAirport {
  iata: string; name: string; short_name: string; city: string; country: string; country_name: string; tz: string;
  places: number; bytes: number; same_city: { iata: string; name: string }[];
}
export interface AirportIndex { schema: 'oa-index/v1'; sample: boolean; airports: IndexAirport[]; ttl: TtlTable }
export type TtlTable = Record<string, Record<string, number>>;
export interface FxSnapshot { sample: true; base: string; date: string; rates: Record<string, number> }

/* Change sets: the one ingestion format. There is no delete operation. */
export const OPS = ['confirm', 'set', 'add_record', 'set_lifecycle', 'add_alternate', 'report_failure'] as const;
export type Op = (typeof OPS)[number];
export interface ChangeOp {
  op: Op;
  record_id: string;
  field?: string;
  value?: Json;
  record?: AirportRecord;
  expect?: { value?: Json; check_date?: string | null; lifecycle?: string };
  evidence?: Evidence;
  note?: string;
}
export interface ChangeSet {
  schema: 'changeset/v1';
  airport: string;
  created: string;
  author: { kind: 'agent' | 'person' | 'crowd'; name: string };
  base?: string;
  still_due?: number;
  ops: ChangeOp[];
  /** Without a record id, an attempt is about the airport: a page searched for something not in the data yet. */
  attempts?: (Attempt & { record_id?: string })[];
}
