/* Hand to my agent: one text anyone can paste into a chat, holding the rules, the schema and the current values. */
import { BRIEF } from './agents-brief';
import { ON_SITE } from './checks';
import { freshness, ttlFor, type FreshStatus } from './freshness';
import type { MergedRecord, OverlayEdit } from './overlay';
import type { AirportMeta, ChangeSet, TtlTable } from './types';

export interface Due { record_id: string; field: string; status: FreshStatus; age: number | null; label: string }
const RANK: Record<FreshStatus, number> = { disputed: 0, stale: 1, unverified: 2, aging: 3, verified: 4 };

export function dueFields(records: Record<string, MergedRecord>, ttl: TtlTable, now: Date): Due[] {
  const out: Due[] = [];
  for (const r of Object.values(records)) {
    if (r.lifecycle !== 'active') continue;
    for (const [field, c] of Object.entries(r.claims)) {
      const f = freshness(c, ttlFor(ttl, r.category, field), now);
      if (f && f.status !== 'verified') out.push({ record_id: r.id, field, status: f.status, age: f.ageDays, label: f.label });
    }
  }
  return out.sort((a, b) => RANK[a.status] - RANK[b.status] || (b.age ?? 1e6) - (a.age ?? 1e6) || a.record_id.localeCompare(b.record_id));
}
/** "wifi.ssid": short enough for a pill. */
export const dueLabel = (d: Due) => `${d.record_id.split(':')[1]!.replace('wifi_network', 'wifi').replace('currency_exchange', 'exchange').replace('sim_kiosk', 'sim_desk').replace('_room', '').replace('_storage', '')}.${d.field.replace('time_limit_minutes', 'time_limit').replace('last_departure', 'last_train')}`;

export interface Bundle { text: string; json: string; bytes: number; preview: string[] }
/** Overlay values are included as "yours" without author, key or device: nothing personal leaves. */
export function buildTask(meta: AirportMeta, base: Record<string, MergedRecord>, overlay: OverlayEdit[], due: Due[], now: Date, full = false): Bundle {
  const pick = due.slice(0, 25);
  const ids = new Set(pick.map((d) => d.record_id));
  const records = Object.fromEntries(Object.values(base).filter((r) => full || ids.has(r.id)).map((r) => {
    const fields = full ? Object.keys(r.claims) : pick.filter((d) => d.record_id === r.id).map((d) => d.field);
    return [r.id, {
      name: r.name.value, lifecycle: r.lifecycle, location: r.location,
      claims: Object.fromEntries(fields.filter((f) => f !== 'password').map((f) => {
        const c = r.claims[f]!;
        return [f, { value: c.value, status: c.status, check_date: c.check_date, ...(c.alternates ? { alternates: c.alternates.map((a) => a.value) } : {}), sources: c.evidence.map((k) => r.evidence[k]?.url).filter((u) => u && u !== ON_SITE) }];
      })),
    }];
  }));
  const bundle = {
    schema: 'oa-agent-bundle/v1', airport: { iata: meta.iata, name: meta.name, terminals: meta.terminals, levels: meta.levels, gates: meta.gates },
    generated: now.toISOString().slice(0, 10), sample_data: !!meta.sample,
    due: pick.map((d) => ({ record_id: d.record_id, field: d.field, why: d.status })),
    overlay: overlay.filter((e) => e.airport === meta.iata && e.op.field !== 'password' && e.op.op !== 'add_record').map((e) => ({ record_id: e.record_id, field: e.field, op: e.op.op, value: e.op.value })),
    records,
  };
  const head = `# Verify ${meta.iata} · ${pick.length} ${pick.length === 1 ? 'field' : 'fields'} due`;
  const text = `${head}\n\n${BRIEF}\n\n## Current values\n\n\`\`\`json\n${JSON.stringify(bundle, null, 1)}\n\`\`\`\n\nReturn changeset.json only.\n`;
  return {
    text, json: JSON.stringify({ ...bundle, brief: BRIEF }, null, 1), bytes: new TextEncoder().encode(text).length,
    preview: [head, '', 'R1  Quote, then claim. No quote, no change.', 'R4  Never delete. Mark closed or moved.', 'R5  Sources disagree? Keep both, mark disputed.', 'R6  Never bypass CAPTCHA or logins.', '', 'allow  official airport pages, OSM, Overture', 'deny   Google Maps, review sites, Reddit text', 'return changeset.json · schema v1'],
  };
}

/** Finds the JSON in an agent's answer, fenced or bare. */
export function extractJson(text: string): unknown {
  const t = text.trim();
  const fenced = [...t.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]!);
  for (const c of [...fenced.reverse(), t, t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
    try { return JSON.parse(c); } catch { /* next */ }
  }
  throw new Error('No JSON found in that text.');
}

/** Your own corrections as a change set others can review. Wi-Fi passwords never go in. */
export function exportChangeSet(airport: string, overlay: OverlayEdit[], now: Date): ChangeSet {
  const ops = overlay.filter((e) => e.airport === airport && e.source !== 'friend' && e.op.field !== 'password').map((e) => {
    if (e.op.op !== 'add_record' || !e.op.record?.claims.password?.value || e.op.record.claims.password.scope === 'public_posted') return e.op;
    const { password: _p, ...claims } = e.op.record.claims;
    return { ...e.op, record: { ...e.op.record, claims } };
  });
  return { schema: 'changeset/v1', airport, created: now.toISOString(), author: { kind: 'person', name: 'traveller' }, ops };
}
