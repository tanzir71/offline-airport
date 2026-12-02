import type { IconName } from '../components/Icon';
import type { AirportRecord, Category, EvidenceMethod, Json } from './types';

export const CATEGORY: Record<Category, { one: string; short: string; icon: IconName; words: string }> = {
  atm: { one: 'ATM', short: 'ATM', icon: 'money', words: 'cash machine bank money withdraw cashpoint' },
  currency_exchange: { one: 'Currency exchange', short: 'Exchange', icon: 'arrows-left-right', words: 'money change forex bureau currency' },
  sim_kiosk: { one: 'SIM desk', short: 'SIM', icon: 'sim-card', words: 'sim esim phone mobile data card roaming' },
  toilet: { one: 'Toilets', short: 'Toilets', icon: 'toilet', words: 'restroom wc bathroom washroom loo lavatory baby changing' },
  water: { one: 'Drinking water', short: 'Water', icon: 'drop', words: 'fountain bottle refill tap drink' },
  prayer_room: { one: 'Prayer room', short: 'Prayer', icon: 'hands-praying', words: 'mosque masjid chapel multifaith mescit musalla pray' },
  restaurant: { one: 'Food', short: 'Food', icon: 'fork-knife', words: 'eat restaurant cafe coffee halal vegetarian meal snack' },
  wifi_network: { one: 'Wi-Fi', short: 'Wi-Fi', icon: 'wifi-high', words: 'wifi internet network login portal ssid' },
  taxi: { one: 'Taxi', short: 'Taxi', icon: 'taxi', words: 'cab ride car rank stand' },
  metro: { one: 'Metro', short: 'Metro', icon: 'subway', words: 'train subway underground rail mrt line' },
  bus: { one: 'Bus', short: 'Bus', icon: 'bus', words: 'coach shuttle night bus' },
  pharmacy: { one: 'Pharmacy', short: 'Pharmacy', icon: 'pill', words: 'chemist medicine drugstore eczane' },
  luggage_storage: { one: 'Luggage storage', short: 'Luggage', icon: 'suitcase-rolling', words: 'left baggage locker bags cloak room' },
  lounge: { one: 'Lounge', short: 'Lounges', icon: 'armchair', words: 'lounge business pay-in' },
  shower: { one: 'Shower', short: 'Showers', icon: 'shower', words: 'shower wash' },
  charging: { one: 'Charging', short: 'Charging', icon: 'plug', words: 'plug socket usb power outlet charge' },
  rest_zone: { one: 'Rest zone', short: 'Rest', icon: 'clock', words: 'sleep overnight seats nap bed pods' },
};

const FIELD: Record<string, string> = {
  existence: 'Is it here', hours: 'Hours', step_free: 'Step-free access', last_departure: 'Last departure', first_departure: 'First departure',
  ssid: 'Network name', auth_type: 'Login type', access_methods: 'Login', cost: 'Cost', time_limit_minutes: 'Time limit', password: 'Password', summary: 'Summary',
  baby_changing: 'Baby changing', id_needed: 'ID needed', overnight_rules: 'Overnight rules', description: 'Description', working: 'In service', access: 'Access',
  rates: 'Rates', fees: 'Fees', sim_rules: 'SIM rules', ride_hailing: 'Ride-hailing', wifi_rule: 'Wi-Fi rule', qibla: 'Qibla marked',
};
export const fieldLabel = (f: string) => FIELD[f] ?? f.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

const ACCESS: Record<string, string> = { sms_otp: 'SMS code', passport_kiosk: 'passport kiosk', password_kiosk: 'kiosk code', click_through: 'Tap to connect', registration: 'Email registration', ticket_login: 'Ticket login' };
export function valueText(field: string, v: Json): string {
  if (v === null || v === undefined) return field === 'time_limit_minutes' ? 'Not known' : field === 'password' ? 'None. Codes are personal, never stored' : 'Not known';
  if (field === 'access_methods' && Array.isArray(v)) {
    const s = v.map((m) => ACCESS[String((m as { method?: string }).method)] ?? String((m as { method?: string }).method)).join(' or ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  if (field === 'emergency' && Array.isArray(v)) return v.map((e) => `${(e as { number: string }).number} ${(e as { for: string }).for}`).join(', ');
  if (field === 'existence') return v ? 'Yes' : 'No';
  if (field === 'auth_type' && v === 'captive_portal') return 'Login page';
  if (field === 'time_limit_minutes') return typeof v === 'number' ? (v % 60 ? `${v} min` : `${v / 60} h`) : String(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'string') return v.charAt(0).toUpperCase() + v.slice(1);
  if (typeof v === 'number') return String(v);
  return JSON.stringify(v);
}

/** terminal · level · side · near, in airport-sign order. */
export function signText(r: AirportRecord): string {
  const l = r.location;
  const parts: string[] = [];
  if (l.terminal && l.terminal !== 'main') parts.push(l.terminal);
  if (l.level) parts.push(l.level);
  if (l.side && l.side !== 'both') parts.push(l.side === 'airside' ? 'Airside' : 'Landside');
  if (l.near) parts.push(`Near ${l.near}`);
  if (l.zone_text) parts.push(l.zone_text);
  return parts.join(' · ');
}

export const METHOD: Record<EvidenceMethod, string> = {
  on_site_observation: 'Seen on site', official_site: 'Official site', official_app: 'Official app', airline_or_operator: 'Operator', osm: 'OpenStreetMap',
  overture: 'Overture Maps', wikidata: 'Wikidata', user_report: 'Traveller report', third_party_review: 'Traveller guide', forum_or_social: 'Forum post',
};
