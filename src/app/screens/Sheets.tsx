/* M10 Evidence sheet, opened from any freshness pill, and the report form behind it. */
import { useState } from 'preact/hooks';
import { Button } from '../../components/bits';
import { ON_SITE, quoteFound } from '../../lib/checks';
import { confidence, baseConfidence, ttlFor } from '../../lib/freshness';
import { CATEGORY, fieldLabel, METHOD, valueText } from '../../lib/labels';
import type { MergedRecord } from '../../lib/overlay';
import { utcStamp } from '../../lib/time';
import type { Evidence, Json } from '../../lib/types';
import { dropDiscovery, report, toast } from '../act';
import { get, set, TTL, useNow, useStore } from '../state';
import { Field, Over, Segment, Sheet, Text } from '../ui';
import { DiscoverySheet } from './Share';

export function Sheets() {
  const s = useStore((x) => x);
  const sh = s.sheet;
  const close = () => set({ sheet: null });
  if (!sh) return null;
  if (sh.kind === 'discovery') {
    const d = s.outbox.find((x) => x.id === sh.id);
    return d ? <DiscoverySheet d={d} onClose={close} onDelete={() => { close(); void dropDiscovery(d.id); }} /> : null;
  }
  const r = s.records[sh.id.slice(0, 3)]?.[sh.id];
  if (!r) return null;
  return sh.kind === 'evidence' ? <EvidenceSheet r={r} field={sh.field} onClose={close} /> : <CorrectSheet r={r} field={sh.field} onClose={close} />;
}

const TITLE: Record<string, string> = { access_methods: 'Login methods', existence: 'Location', summary: 'Summary' };
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

export function EvidenceCard({ ev, ttl, now }: { ev: Evidence; ttl: number; now: Date }) {
  const onSite = ev.method === 'on_site_observation' || ev.url === ON_SITE;
  const found = quoteFound(ev);
  const c = confidence(ev, ttl, now);
  const who = ev.verifier.kind === 'agent' && (ev.method === 'osm' || ev.method === 'overture') ? `Copied from the map by ${ev.verifier.name}` : ev.verifier.kind === 'agent' ? `Checked by agent ${ev.verifier.name}${ev.verifier.run ? ` · ${ev.verifier.run.startsWith('gh-actions/') ? 'Actions run' : ev.verifier.run}` : ''}` : ev.verifier.kind === 'crowd' ? `Seen by ${ev.verifier.name}` : `Reported by a ${ev.verifier.name}`;
  return (
    <article class="card pad14">
      <div class="split">
        {onSite ? <span class="t-label-m">On site</span> : <a class="t-label-m wrap-any" href={ev.url} target="_blank" rel="noopener noreferrer">{host(ev.url)}</a>}
        <span class="method">{METHOD[ev.method]}</span>
      </div>
      {ev.quote && <blockquote class="quote">“{ev.quote}”</blockquote>}
      <div class="col g2 t-mono-s">
        <span class="c3">Retrieved {utcStamp(ev.retrieved_at)}</span>
        {ev.archived_url ? <a class="c-fresh" href={ev.archived_url} target="_blank" rel="noopener noreferrer">Archived · {found === false ? 'quote not found in snapshot' : 'quote matched in snapshot'}</a>
          : ev.archive_status === 'failed' ? <span class="c-aging">Archive failed · {found ? 'quote matched in saved text' : 'quote not confirmed'}</span>
          : onSite ? null : <span class={found ? 'c-fresh' : 'c3'}>{found ? 'Quote matched in saved text · not archived' : found === false ? 'Quote not found in saved text' : 'Not archived · quote not confirmed'}</span>}
        <span class="c3">{who}</span>
        {ev.sample && <span class="c3">Sample evidence, not a real quote</span>}
      </div>
      <p class="t-body-s c2">Confidence {c.toFixed(2)}{c >= baseConfidence(ev.method) - 0.005 ? `, halves every ${ttl} days` : `, down from ${baseConfidence(ev.method).toFixed(2)}`}</p>
    </article>
  );
}

function EvidenceSheet({ r, field, onClose }: { r: MergedRecord; field: string; onClose: () => void }) {
  const now = useNow();
  const c = r.claims[field];
  const ttl = ttlFor(TTL, r.category, field);
  const keys = c ? [...new Set([...c.evidence, ...(c.alternates ?? []).flatMap((a) => a.evidence)])] : [];
  const mine = get().overlay.filter((e) => e.record_id === r.id).length;
  return (
    <Sheet label={`Evidence for ${fieldLabel(field)}, ${r.name.value}`} onClose={onClose}>
      <div class="col g4">
        <p class="t-overline c2">Evidence</p>
        <h2 class="t-h2">{TITLE[field] ?? fieldLabel(field)}</h2>
        <p class="t-body-s c2">Verified when one official source is under {ttl} days old, or two independent sources agree.</p>
      </div>
      {keys.map((k) => r.evidence[k] && <EvidenceCard key={k} ev={r.evidence[k]!} ttl={ttl} now={now} />)}
      {!keys.length && <div class="card pad"><p class="t-body-m">No source has confirmed this yet. Treat it as a hint.</p></div>}
      <div class="split">
        <div class="col g2"><span class="t-label-s">History</span><span class="t-mono-s c3">{mine ? `${mine} local ${mine === 1 ? 'edit' : 'edits'} · ` : ''}{r.history_ref ?? 'Added on this phone'}</span></div>
        <Button kind="secondary" size="field" onClick={() => set({ sheet: { kind: 'correct', id: r.id, field } })}>Report a problem</Button>
      </div>
    </Sheet>
  );
}

type Kind = 'set' | 'closed' | 'confirm';
function CorrectSheet({ r, field, onClose }: { r: MergedRecord; field: string; onClose: () => void }) {
  const cur = r.claims[field]?.value ?? null;
  const editable = field !== 'existence' && field !== 'password' && (cur === null || ['string', 'number', 'boolean'].includes(typeof cur));
  const [kind, setKind] = useState<Kind>(editable ? 'set' : 'closed');
  const [value, setValue] = useState(typeof cur === 'boolean' ? (cur ? 'yes' : 'no') : typeof cur === 'string' || typeof cur === 'number' ? String(cur) : '');
  const [note, setNote] = useState('');
  const [share, setShare] = useState(true);
  const parsed: Json = typeof cur === 'boolean' ? value === 'yes' : typeof cur === 'number' ? Number(value) : field === 'time_limit_minutes' && /^\d+$/.test(value) ? Number(value) : value.trim();
  const ok = kind !== 'set' || (value.trim() !== '' && parsed !== cur && !(typeof parsed === 'number' && Number.isNaN(parsed)));
  const save = async () => {
    await report(r, kind, field, kind === 'set' ? parsed : null, note.trim(), share);
    onClose();
    toast(share ? 'Saved on this phone, and waiting in Share.' : 'Saved on this phone.');
  };
  const opts: [Kind, string][] = [...(editable ? [['set', 'Wrong value'] as [Kind, string]] : []), ['closed', 'Not there'], ['confirm', 'Still right']];
  return (
    <Sheet label="Report a problem" onClose={onClose}>
      <div class="col g4"><p class="t-overline c2">{CATEGORY[r.category].one} · {fieldLabel(field)}</p><h2 class="t-h2">Report a problem</h2><p class="t-body-s c2">Your version shows on this phone straight away. The shared data changes only after review.</p></div>
      <Segment label="What is wrong" size="s" value={kind} options={opts} onPick={setKind} />
      <form class="col g14" onSubmit={(e) => { e.preventDefault(); if (ok) void save(); }}>
        {kind === 'set' && (
          <Field label={`Was: ${valueText(field, cur)}`}>
            {typeof cur === 'boolean'
              ? <span class="input"><select value={value} onChange={(e) => setValue(e.currentTarget.value)}><option value="yes">Yes</option><option value="no">No</option></select></span>
              : <Text value={value} onInput={setValue} maxLength={200} placeholder="What you saw" />}
          </Field>
        )}
        <Field label="Note, optional"><Text value={note} onInput={setNote} maxLength={200} /></Field>
        <label class="row"><input type="checkbox" checked={share} onChange={(e) => setShare(e.currentTarget.checked)} /><span class="t-body-s c2">Also queue it in Share. Nothing is sent until you choose.</span></label>
        <Button size="xl" block type="submit" disabled={!ok}>Save correction</Button>
      </form>
      <Over tone="c3" as="p">Signed with this device’s key</Over>
    </Sheet>
  );
}
