/* M15 Your data, M16 Hand to my agent, M17 Review changes, M18 Sync with your fork, backup import. */
import { useEffect, useState } from 'preact/hooks';
import { Freshness } from '../../components/Freshness';
import { Icon } from '../../components/Icon';
import { Button, IconTile } from '../../components/bits';
import { buildTask, dueFields, dueLabel, exportChangeSet, extractJson } from '../../lib/agent';
import { applyBackup, BackupError, diffBackup, makeBackup, readBackup, type Backup, type DiffRow } from '../../lib/backup';
import { delSetting, getSetting, setSetting, type SavedPack } from '../../lib/db';
import { deviceFile, ForkError, type ForkConfig } from '../../lib/fork';
import { CATEGORY, fieldLabel, valueText } from '../../lib/labels';
import type { OverlayEdit } from '../../lib/overlay';
import { REPO_URL, validRepo } from '../../lib/repo';
import { accepted, defaultTake, editsFrom, rejectText, reviewChangeSet, type Review } from '../../lib/review';
import { copyText, saveFile } from '../../lib/share';
import { bytes, dayMonth, dayMonthTime } from '../../lib/time';
import type { ChangeSet } from '../../lib/types';
import { checkUpdates, dropEdit, putEdits, toast } from '../act';
import { go } from '../router';
import { currentAirport, metaOf, openEvidence } from '../select';
import { changed, download, get, remove, requestPersist, saveSettings, TTL, updatesDue, useNow, useStore } from '../state';
import { eraseFork, getFork, saveFork, syncFork } from '../sync';
import { Box, Field, Head, Item, Over, pickedFile, Screen, Segment, Text, TopBar } from '../ui';

export const CREDIT = 'Data © OpenStreetMap contributors (ODbL) · Overture Maps Foundation (CDLA Permissive 2.0, ODbL) · OurAirports · Wikidata (CC0).';

/* ---- M15 ---- */
export async function exportBackup(): Promise<void> {
  const text = JSON.stringify(await makeBackup(get(), new Date()));
  const name = `offline-airport-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([text], name, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Offline Airport backup' }); return; } catch (e) { if ((e as DOMException).name === 'AbortError') return; }
  }
  saveFile(name, text);
  toast(`Saved ${name} · ${bytes(file.size)}`);
}
export function saveChangeSet(iata: string): void {
  const cs = exportChangeSet(iata, get().overlay, new Date());
  if (!cs.ops.length) { toast('Nothing to export for this airport.'); return; }
  saveFile(`changeset-${iata}.json`, `${JSON.stringify(cs, null, 2)}\n`);
}

export function Data() {
  const s = useStore((x) => x);
  const [busy, setBusy] = useState(false);
  const packs = Object.values(s.packs).sort((a, b) => a.iata.localeCompare(b.iata));
  const total = packs.reduce((n, p) => n + p.bytes, 0);
  const last = packs.map((p) => p.verified_at).sort().at(-1);
  const airports = [...new Set(s.overlay.map((e) => e.airport))];
  const due = updatesDue(s);
  const check = async () => { setBusy(true); await checkUpdates(); setBusy(false); };
  return (
    <Screen tab="data">
      <h1 class="t-h1">Your data</h1>
      {s.update && <Box tone="fresh" icon="arrow-clockwise" title="A new version of the app is ready" right={<Button size="m" onClick={s.update}>Reload</Button>}>Your packs and edits stay as they are.</Box>}
      <Over>Airports on this phone</Over>
      <div class="card list">
        {packs.map((p) => <PackRow key={p.iata} p={p} due={due.includes(p.iata)} busy={busy} />)}
        <Item tight icon="plus" tile title="Add an airport" href="#/pick" />
      </div>
      <Button kind={due.length ? 'primary' : 'secondary'} size="field" block icon="arrow-clockwise" disabled={busy || !packs.length} onClick={() => void check()}>
        {busy ? 'Checking' : due.length ? `Update ${due.join(', ')}` : 'Check for updates'}
      </Button>
      <p class="t-body-s c3">Downloads what changed in the published data, and re-checks every pack against its fingerprint. Your edits stay.</p>
      <section class="card pad" style={{ gap: '10px' }} aria-label="Storage">
        <div class="row" style={{ gap: '10px' }}><Icon name="shield-check" size={22} class="c-fresh" /><h2 class="t-label-m">Stored on this phone</h2></div>
        <dl class="col g10">
          <div class="split"><dt class="t-body-s c2">Persistent storage</dt><dd class="t-mono-s">{s.storage?.persisted ? 'granted' : <button type="button" class="link" onClick={() => void requestPersist()}>not granted · ask</button>}</dd></div>
          <div class="split"><dt class="t-body-s c2">Packs</dt><dd class="t-mono-s">{packs.length ? `${packs.map((p) => p.iata).join(', ')} · ${bytes(total)}` : 'none'}</dd></div>
          <div class="split"><dt class="t-body-s c2">Last verified</dt><dd class="t-mono-s">{last ? dayMonthTime(last) : 'never'}</dd></div>
        </dl>
      </section>
      <Over>Your corrections</Over>
      <section class="card pad" style={{ gap: '10px' }}>
        <p class="t-label-m"><span class="t-code-m" style={{ paddingRight: '8px' }}>{s.overlay.length}</span>{s.overlay.length === 1 ? 'local edit' : 'local edits'} on top of the shared data</p>
        <div class="btns">
          <Button kind="secondary" size="field" href="#/data/edits">Review</Button>
          <Button kind="secondary" size="field" disabled={!s.overlay.length} onClick={() => { if (airports.length === 1) saveChangeSet(airports[0]!); else go('/data/edits'); }}>Export change set</Button>
        </div>
      </section>
      <Over>Backup and agents</Over>
      <div class="card list">
        <Item tight tile icon="export" title="Export offline pack" text="Data, edits and settings in one file." onClick={() => void exportBackup()} />
        <Item tight tile icon="download-simple" title="Import a backup" text="Shows a diff before anything changes." href="#/data/import" />
        <Item tight tile icon="terminal-window" title="Hand to my agent" text="Any AI chat can re-check an airport." href="#/data/agent" />
        <Item tight tile icon="github-logo" title="Sync with your fork" text="Commit edits to your own repo." href="#/data/fork" />
      </div>
      <p class="t-body-s c3">{CREDIT}</p>
      <Over>Appearance</Over>
      <Segment label="Appearance" size="s" value={s.settings.theme} options={[['auto', 'Automatic'], ['day', 'Day'], ['night', 'Night']]} onPick={(theme) => void saveSettings({ theme })} />
      {REPO_URL && <p class="t-body-s c3"><a class="link" href={REPO_URL} target="_blank" rel="noopener noreferrer">Source code and data</a></p>}
    </Screen>
  );
}

/** One saved airport: update it when the published data changed, or take it off this phone after one more tap. */
function PackRow({ p, due, busy }: { p: SavedPack; due: boolean; busy: boolean }) {
  const [sure, setSure] = useState(false);
  const [working, setWorking] = useState(false);
  const update = async () => { setWorking(true); const ok = await download([p.iata]); setWorking(false); toast(ok ? `${p.iata} updated.` : `${p.iata} did not download. Try again online.`); };
  return (
    <div class="item" data-tight>
      <span class="code-box">{p.iata}</span>
      <span class="col grow g6">
        <span class="col g2">
          <span class="t-label-m">{p.meta.name}</span>
          <span class="t-mono-s c3">{sure ? 'Remove from this phone? Your edits stay.' : `${bytes(p.bytes)} · saved ${dayMonth(p.saved_at)}${due ? ' · update ready' : ''}`}</span>
        </span>
        <span class="row g6">
          {sure ? (
            <>
              <Button kind="danger" size="m" icon="trash" onClick={() => void remove(p.iata).then(() => toast(`${p.iata} removed. Your edits stay.`))}>{`Remove ${p.iata}`}</Button>
              <Button kind="secondary" size="m" label={`Keep ${p.meta.name}`} onClick={() => setSure(false)}>Keep</Button>
            </>
          ) : (
            <>
              {due && <Button kind="primary" size="m" icon="arrow-clockwise" label={`Update ${p.meta.name}`} disabled={busy || working} onClick={() => void update()}>{working ? 'Updating' : 'Update'}</Button>}
              <Button kind="secondary" size="m" icon="trash" label={`Remove ${p.meta.name}`} onClick={() => setSure(true)}>Remove</Button>
            </>
          )}
        </span>
      </span>
    </div>
  );
}

export function editText(e: OverlayEdit): string {
  if (e.op.op === 'confirm') return 'Still right';
  if (e.op.op === 'report_failure') return e.op.note ?? 'Reported a problem';
  if (e.op.op === 'add_record') return 'New place';
  if (e.op.op === 'set_lifecycle') return `Marked ${String(e.op.value)}`;
  return valueText(e.field, e.op.value ?? null);
}
export function Edits() {
  const s = useStore((x) => x);
  const by = [...new Set(s.overlay.map((e) => e.airport))].sort();
  return (
    <Screen bare gap={16}>
      <TopBar to="/data" title="Your corrections" />
      <Head title={`${s.overlay.length} local ${s.overlay.length === 1 ? 'edit' : 'edits'}`} text="They sit on top of the shared data and survive every update. Undo brings the shared value back." />
      {by.map((iata) => (
        <section key={iata} class="col g12">
          <div class="split"><Over>{iata}</Over><button type="button" class="link" onClick={() => saveChangeSet(iata)}>Export change set</button></div>
          <div class="card list">
            {s.overlay.filter((e) => e.airport === iata).map((e) => {
              const r = s.records[iata]?.[e.record_id];
              return (
                <div key={e.key} class="item" data-top>
                  <IconTile icon={CATEGORY[r?.category ?? 'toilet'].icon} />
                  <span class="col grow g2"><a class="t-label-m" href={`#/place/${e.record_id}`}>{r?.name.value ?? e.record_id}</a><span class="t-body-s">{e.field.startsWith('@') ? editText(e) : `${fieldLabel(e.field)}: ${editText(e)}`}</span><span class="t-mono-s c3">{e.source === 'you' ? 'You' : e.source === 'friend' ? 'From a friend' : e.author} · {dayMonthTime(e.updatedAt)}{r?.conflicts?.includes(e.field) ? ' · shared value changed since' : ''}</span></span>
                  <button type="button" class="link" onClick={() => void dropEdit(e.key)}>Undo</button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {!by.length && <div class="card pad"><p class="t-body-m c2">No edits yet. Open any freshness pill and tap “Report a problem”.</p></div>}
    </Screen>
  );
}

/* ---- backup import ---- */
export function ImportBackup() {
  const s = useStore((x) => x);
  const [b, setB] = useState<Backup | null>(null);
  const [rows, setRows] = useState<DiffRow[]>([]);
  const [error, setError] = useState('');
  const read = async (f: File | undefined) => {
    if (!f) return;
    setError('');
    try { const x = await readBackup(await f.text()); setB(x); setRows(diffBackup(x, get())); } catch (e) { setB(null); setError(e instanceof BackupError ? e.message : 'That file could not be read.'); }
  };
  const apply = async () => {
    if (!b) return;
    const r = await applyBackup(b, rows, get());
    await saveSettings({ ...r.settings, onboarded: true });
    await changed();
    toast(`Imported ${r.taken} ${r.taken === 1 ? 'item' : 'items'}.`);
    go('/data');
  };
  const groups = [...new Set(rows.map((r) => r.group))];
  const taken = rows.filter((r) => r.take === 'theirs').length;
  void s;
  return (
    <Screen bare gap={16}>
      <TopBar to="/data" title="Import a backup" code="Works offline" />
      <Head title={b ? `${rows.length} ${rows.length === 1 ? 'difference' : 'differences'}` : 'Choose a backup file'} text={b ? `Made ${dayMonthTime(b.created)}. Nothing changes until you apply it.` : 'A file made with “Export offline pack”. Every pack inside is checked against its fingerprint.'} />
      <label class="dashed"><Icon name="file" size={20} /><span class="t-body-s grow">{b ? 'Choose a different file' : 'Choose a file'}</span><input class="visually-hidden" type="file" accept=".json,application/json" aria-label="Backup file" onChange={(e) => void read(pickedFile(e))} /></label>
      {error && <div role="alert"><Box tone="stale" icon="warning">{error}</Box></div>}
      {b && !rows.length && <Box tone="fresh" icon="check" title="Nothing to import">Everything in this file is already on this phone.</Box>}
      {groups.map((g) => (
        <section key={g} class="col g12">
          <Over>{g}</Over>
          {rows.filter((r) => r.group === g).map((r) => (
            <div key={r.id} class="card pad14">
              <p class="t-mono-s c3">{r.label}</p>
              <p class="row" style={{ flexWrap: 'wrap' }}><span class="t-body-m old" data-cut={r.mine && r.take === 'theirs' ? '' : undefined}>{r.mine ?? '—'}</span><Icon name="caret-right" size={16} class="c3" /><span class="t-label-m wrap-any">{r.theirs}</span></p>
              <Segment label={r.label} size="s" value={r.take} options={[['mine', r.mine === null ? 'Leave out' : 'Keep mine'], ['theirs', r.mine === null ? 'Add' : 'Take theirs']]} onPick={(take) => setRows(rows.map((x) => (x.id === r.id ? { ...x, take } : x)))} />
            </div>
          ))}
        </section>
      ))}
      {rows.length > 0 && <Button size="xl" block disabled={!taken} onClick={() => void apply()}>{taken ? `Import ${taken} ${taken === 1 ? 'item' : 'items'}` : 'Keep everything as it is'}</Button>}
    </Screen>
  );
}

/* ---- M16 ---- */
export function Agent({ iata: want }: { iata: string | null }) {
  const s = useStore((x) => x);
  const now = useNow();
  const iata = want && s.packs[want] ? want : currentAirport(s, now);
  const meta = metaOf(s, iata);
  const [paste, setPaste] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  if (!iata || !meta) return <Screen bare gap={16}><TopBar to="/data" title="Hand to my agent" /><Head title="Download an airport first" text="An agent re-checks the facts saved on this phone." /><Button size="xl" block href="#/pick">Pick airports</Button></Screen>;
  const due = dueFields(s.base[iata] ?? {}, TTL, now);
  const task = buildTask(meta, s.base[iata] ?? {}, s.overlay, due, now);
  const open = async () => {
    setError('');
    try {
      const json = extractJson(text);
      await setSetting('review', { json, imported: new Date().toISOString() });
      go(`/airport/${iata}/review`);
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <Screen bare>
      <TopBar to="/data" title="Hand to my agent" right={Object.keys(s.packs).length > 1 ? <label class="t-overline switcher">{iata}<select aria-label="Airport" value={iata} onChange={(e) => go(`/data/agent?iata=${e.currentTarget.value}`)}>{Object.keys(s.packs).sort().map((i) => <option key={i}>{i}</option>)}</select></label> : <span class="t-overline">{iata}</span>} />
      <Head title={`Ask an agent to re-check ${iata}`} text="Paste this into any AI chat or coding agent. It returns a change set with quotes and archived links. Nothing changes until you review it." />
      <pre class="task">{task.preview.map((l, i) => <span key={i} class={i === 0 || i === task.preview.length - 1 ? 'hl' : undefined}>{l || ' '}{'\n'}</span>)}</pre>
      <Over>Fields due</Over>
      <div class="pills">
        {due.slice(0, 5).map((d) => <Freshness key={`${d.record_id}${d.field}`} status={d.status} label={dueLabel(d)} onOpen={() => openEvidence(d.record_id, d.field)} />)}
        {due.length > 5 && <Freshness status="unverified" label={`+${due.length - 5} more`} />}
        {!due.length && <p class="t-body-s c2">Nothing is due. The task still lets an agent confirm what is there.</p>}
      </div>
      <div class="actions">
        <Button size="xl" block onClick={() => { void copyText(task.text).then((ok) => toast(ok ? 'Task copied. Paste it into your agent.' : 'Copy is blocked here. Save the file instead.')); }}>Copy task</Button>
        <Button kind="secondary" size="xl" block onClick={() => setPaste(!paste)}>Paste the agent’s answer</Button>
      </div>
      {paste && (
        <form class="card pad" onSubmit={(e) => { e.preventDefault(); void open(); }}>
          <Field label="The agent’s answer"><span class="input mono"><textarea rows={6} spellcheck={false} value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder="changeset.json" /></span></Field>
          <label class="dashed"><Icon name="file" size={20} /><span class="t-body-s grow">Or choose changeset.json</span><input class="visually-hidden" type="file" accept=".json,application/json,.txt" aria-label="Change set file" onChange={(e) => { const f = pickedFile(e); if (f) void f.text().then(setText); }} /></label>
          {error && <div role="alert"><Box tone="stale" icon="warning">{error}</Box></div>}
          <Button size="field" block type="submit" disabled={!text.trim()}>Review changes</Button>
        </form>
      )}
      <p class="t-body-s c3 center">{bytes(task.bytes)} · includes the schema, the rules and current values. No personal data.</p>
      <div class="btns">
        <Button kind="ghost" size="field" icon="file" onClick={() => saveFile(`verify-${iata}.txt`, task.text, 'text/plain')}>Save as a file</Button>
        <Button kind="ghost" size="field" icon="terminal-window" onClick={() => saveFile(`agent-bundle-${iata}.json`, buildTask(meta, s.base[iata] ?? {}, s.overlay, due, now, true).json)}>Whole airport as JSON</Button>
      </div>
    </Screen>
  );
}

/* ---- M17 ---- */
export function useReview(iata: string): { review: Review | null; loaded: boolean; imported: string | null; take: Record<number, 'mine' | 'theirs'>; setTake: (i: number, t: 'mine' | 'theirs') => void; apply: () => Promise<void>; exportPr: () => void; count: number; discard: () => Promise<void> } {
  const s = useStore((x) => x);
  const [json, setJson] = useState<unknown>(undefined);
  const [imported, setImported] = useState<string | null>(null);
  const [take, set] = useState<Record<number, 'mine' | 'theirs'>>({});
  useEffect(() => { void getSetting<{ json: unknown; imported: string }>('review').then((j) => { setJson(j?.json ?? null); setImported(j?.imported ?? null); }); }, []);
  const review = json ? reviewChangeSet(json, metaOf(s, iata), s.records[iata] ?? {}) : null;
  useEffect(() => { if (review) set(Object.fromEntries(review.items.map((i) => [i.index, defaultTake(i)]))); }, [json, s.ready]);
  const picked = Object.fromEntries((review?.items ?? []).map((i) => [i.index, take[i.index] ?? defaultTake(i)]));
  const edits = review && !review.fatal.length ? editsFrom(review, picked, s.base[iata] ?? {}, new Date()) : [];
  const discard = async () => { await delSetting('review'); setJson(null); };
  return {
    review, loaded: json !== undefined, imported, take: picked, count: edits.length, discard,
    setTake: (i, t) => set({ ...picked, [i]: t }),
    apply: async () => { await putEdits(edits); await discard(); toast(`Applied ${edits.length} ${edits.length === 1 ? 'change' : 'changes'} on this device.`); go(`/airport/${iata}`); },
    exportPr: () => { const cs = review && accepted(review, picked); if (cs?.ops.length) saveFile(`changeset-${iata}.json`, `${JSON.stringify(cs satisfies ChangeSet, null, 2)}\n`); else toast('Take at least one change first.'); },
  };
}
export function ReviewMobile({ iata }: { iata: string }) {
  const { review: r, loaded, take, setTake, apply, exportPr, count } = useReview(iata);
  if (!r) return <Screen bare gap={16}><TopBar to="/data/agent" title="Review changes" code={iata} />{loaded && <><Head title="Nothing to review" text="Hand a task to your agent, then paste its answer." /><Button size="xl" block href={`#/data/agent?iata=${iata}`}>Hand to my agent</Button></>}</Screen>;
  const evid = r.items.filter((i) => i.op ? i.op.evidence : true);
  const found = evid.filter((i) => i.quote === true).length;
  const bad = r.items.filter((i) => i.errors.length);
  return (
    <Screen bare>
      <TopBar to={`/data/agent?iata=${iata}`} title="Review changes" code={r.airport || iata} />
      <div class="card item" data-tight style={{ padding: '14px' }}>
        <IconTile icon="terminal-window" tone="sign" />
        <div class="col grow g6"><h1 class="t-label-m">{r.author} · {r.items.length} proposed</h1><div class="pills"><Freshness status={found === evid.length ? 'verified' : found ? 'verified' : 'stale'} label={`Quotes found ${found}/${evid.length}`} />{bad.length > 0 && <Freshness status="stale" label={`${bad.length} rejected`} />}</div></div>
      </div>
      {r.fatal.map((n) => <Box key={n.code + n.where} tone="stale" icon="warning"><span class="t-mono-s tone">{n.code}</span><br />{n.message}</Box>)}
      {r.items.filter((i) => !i.errors.length).map((i) => (
        <article key={i.index} class="card pad14">
          <p class="t-mono-s c3">{i.label}</p>
          <p class="row" style={{ flexWrap: 'wrap' }}><span class="t-body-m old" data-cut={i.cut ? '' : undefined}>{i.oldText}</span><Icon name="caret-right" size={16} class="c3" /><span class="t-label-m wrap-any">{i.newText}</span></p>
          {i.op?.evidence && <p class="row t-body-s c2" style={{ gap: '6px' }}><Icon name={i.quote ? 'check' : 'warning'} size={14} class={i.quote ? 'c-fresh' : 'c-aging'} /><a href={i.op.evidence.archived_url ?? i.op.evidence.url} target="_blank" rel="noopener noreferrer">{i.host} · {i.quote ? (i.op.evidence.archived_url ? 'archived' : 'quote matched') : 'quote not checked'}</a></p>}
          <Segment label={i.label} size="s" value={take[i.index]!} options={[['mine', 'Keep mine'], ['theirs', 'Take theirs']]} onPick={(t) => setTake(i.index, t)} />
        </article>
      ))}
      {bad.map((i) => <Box key={i.index} tone="stale" icon="warning"><span class="t-mono-s tone" style={{ display: 'block', paddingBottom: '2px' }}>{i.errors[0]!.code}</span>{rejectText(i)}</Box>)}
      <div class="actions">
        <Button size="xl" block disabled={!count} onClick={() => void apply()}>{count ? `Apply ${count} ${count === 1 ? 'change' : 'changes'}` : 'Nothing to apply'}</Button>
        <Button kind="ghost" size="xl" block class="t-label-s" onClick={exportPr}>Export for a pull request</Button>
      </div>
    </Screen>
  );
}

/* ---- M18 ---- */
const ago = (iso: string, now: Date) => { const m = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
export function Fork() {
  const s = useStore((x) => x);
  const now = useNow();
  const [cfg, setCfg] = useState<ForkConfig | null>(null);
  const [repo, setRepo] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { void getFork().then((c) => { if (c) { setCfg(c); setRepo(c.repo); } }); }, []);
  const sync = async () => {
    setError('');
    const next: ForkConfig = { ...(cfg ?? {}), repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/g, ''), token: token.trim() || cfg?.token || '' };
    if (!validRepo(next.repo)) { setError('Write the repository as you/offline-airport.'); return; }
    if (!next.token) { setError('Paste a fine-grained token for that repository.'); return; }
    setBusy(true);
    try { const done = await syncFork(next); setCfg(done); setToken(''); toast('Committed to your fork.'); } catch (e) { setError(e instanceof ForkError ? e.message : 'The fork could not be reached.'); if (!cfg) await saveFork(next).then(() => setCfg(next)); }
    setBusy(false);
  };
  const path = cfg?.path ?? deviceFile(s.settings.deviceName);
  return (
    <Screen bare>
      <TopBar to="/data" title="Sync with your fork" />
      <Head title="Your own copy on GitHub" text="The app commits your edits straight to your fork. No server in between." />
      <ol class="card list">
        {['Fork offline-airport on GitHub', 'Create a fine-grained token for that repo only, with Contents read and write', 'Paste the repo and token below'].map((t, i) => <li key={t} class="item" data-top><span class="num">{i + 1}</span><span class="t-body-m c1 grow">{i === 0 && REPO_URL ? <a class="link" style={{ font: 'inherit' }} href={`${REPO_URL}/fork`} target="_blank" rel="noopener noreferrer">{t}</a> : i === 1 ? <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">{t}</a> : t}</span></li>)}
      </ol>
      <form class="col g14" onSubmit={(e) => { e.preventDefault(); void sync(); }}>
        <div class="card pad" style={{ gap: '14px' }}>
          <Field label="Repository"><Text mono value={repo} onInput={setRepo} placeholder="you/offline-airport" /></Field>
          <Field label="Token"><Text mono type="password" autocomplete="off" value={token} onInput={setToken} placeholder={cfg?.token ? 'github_pat_••••••••••••' : 'github_pat_'} /></Field>
        </div>
        {cfg?.lastSync && <Box tone="fresh" icon="check" title={`Connected · last commit ${ago(cfg.lastSync, now)}`}><span class="t-mono-s c1">{path}</span></Box>}
        {error && <div role="alert"><Box tone="stale" icon="warning">{error}</Box></div>}
        <p class="t-body-s c2">The token stays on this phone. Anyone using this browser profile could use it, so erase it when you are done.</p>
        <div class="btns">
          <Button kind="secondary" size="field" disabled={!cfg?.token} onClick={() => { void eraseFork().then(() => { setCfg(null); setToken(''); toast('Token erased from this phone.'); }); }}>Erase token</Button>
          <Button size="field" type="submit" disabled={busy}>{busy ? 'Syncing' : 'Sync now'}</Button>
        </div>
      </form>
    </Screen>
  );
}
