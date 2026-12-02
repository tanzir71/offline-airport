/* M11 Add a discovery, M12 Outbox, M13 Share with a friend, and import of both. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { Button, Chip, DataStatus, IconTile, LocationSign } from '../../components/bits';
import { changeSetNotices, parseChangeSet, type Notice } from '../../lib/checks';
import { draft, localOp, parsePayload, publicOf, RefusedError, signed, verifyDiscovery, type Discovery, type DiscoveryWhere, type PublicDiscovery } from '../../lib/discovery';
import { issueLink } from '../../lib/issue';
import { CATEGORY, signText } from '../../lib/labels';
import { makeEdit, type MergedRecord } from '../../lib/overlay';
import { stripPhoto } from '../../lib/photo';
import { Qr, QR_COMFORT, QR_MAX } from '../../lib/qr';
import { REPO } from '../../lib/repo';
import { copyText, pack, payloadOf, shareUrl, unpack, webShare } from '../../lib/share';
import { tripDate } from '../../lib/time';
import type { AirportRecord, Category } from '../../lib/types';
import { parseWifi, wifiCode } from '../../lib/wifi';
import { markOpened, putDiscovery, putEdits, toast, uuid } from '../act';
import { LazyScanner } from '../LazyScanner';
import { go } from '../router';
import { claimFresh, currentAirport, metaOf } from '../select';
import { get, set, useNow, useStore } from '../state';
import { flush } from '../sync';
import { Box, Field, Head, Item, Over, pickedFile, Screen, Segment, Sheet, Text, TopBar } from '../ui';

const KINDS: [Category, string][] = [['wifi_network', 'Wi-Fi'], ['atm', 'ATM'], ['water', 'Water'], ['prayer_room', 'Prayer'], ['toilet', 'Toilet'], ['restaurant', 'Food'], ['charging', 'Charging']];
export const whereText = (w: DiscoveryWhere): string => signText({ location: { ...w, terminal: w.terminal, zone_text: null, geo: null } } as unknown as AirportRecord);
export function subOf(d: PublicDiscovery): string {
  if (d.wifi) return `Wi-Fi · ${d.wifi.sharing === 'posted' ? 'posted publicly' : 'for customers'}${d.where.level ? ` · ${d.where.level}` : ''}${d.where.side ? ` ${d.where.side}` : ''}`;
  return d.note || `${CATEGORY[d.category].one}${whereText(d.where) ? ` · ${whereText(d.where)}` : ''}`;
}

/* ---- M11 ---- */
type Sharing = 'posted' | 'customer';
export function AddDiscovery({ kind }: { kind: string | null }) {
  const s = useStore((x) => x);
  const iata = currentAirport(s, new Date());
  const meta = metaOf(s, iata);
  const [cat, setCat] = useState<Category>(KINDS.find(([c]) => c === kind)?.[0] ?? 'wifi_network');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [password, setPassword] = useState('');
  const [sharing, setSharing] = useState<Sharing>('posted');
  const [where, setWhere] = useState<DiscoveryWhere>({ level: null, side: null, near: null, terminal: meta && meta.terminals.length === 1 ? meta.terminals[0]! : null });
  const [editing, setEditing] = useState(true);
  const [scan, setScan] = useState(false);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [error, setError] = useState('');
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : ''), [photo]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  if (!iata || !meta) return <Screen bare gap={16}><TopBar to="/share" title="Add a discovery" code="Works offline" /><Head title="Download an airport first" text="A discovery belongs to an airport that is saved on this phone." /><Button size="xl" block href="#/pick">Pick airports</Button></Screen>;
  const wifi = cat === 'wifi_network';
  const scanned = (t: string) => {
    setScan(false);
    const w = parseWifi(t);
    if (!w) { setError('That code is not a Wi-Fi code.'); return; }
    if (w.enterprise) { setError('That network uses a personal login, so it is never stored.'); return; }
    setError('');
    setTitle(w.ssid);
    setPassword(w.password ?? '');
  };
  const save = async () => {
    try {
      const now = new Date();
      const u = draft({ airport: iata, category: cat, title, note, where, ...(wifi ? { wifi: { ssid: title, password, sharing } } : {}) }, s.records[iata] ?? {}, now, uuid());
      const d = await signed(u);
      if (photo) d.local = { photo };
      await putDiscovery(d);
      if (d.op) await putEdits([makeEdit(localOp(d.op, now), s.base[iata]?.[d.op.record_id], 'you', 'you', now)]);
      toast('Saved to the outbox. Nothing is sent until you choose.');
      go('/share');
    } catch (e) { setError(e instanceof RefusedError ? e.message : 'That could not be saved on this phone.'); }
  };
  const sign = whereText(where);
  return (
    <Screen bare>
      <TopBar to="/share" title="Add a discovery" code="Works offline" />
      <h1 class="t-h1">What did you find?</h1>
      <div class="chips" role="group" aria-label="Kind">{KINDS.map(([c, l]) => <Chip key={c} on={c === cat} onClick={() => setCat(c)}>{l}</Chip>)}</div>
      <form class="col g14" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div class="card pad" style={{ gap: '14px' }}>
          <Field label={wifi ? 'Network name, exact spelling' : 'Name on the sign'}><Text value={title} onInput={setTitle} required maxLength={wifi ? 32 : 80} /></Field>
          {wifi && sharing === 'posted' && (
            <Field label="Password">
              <Text type="password" value={password} onInput={setPassword} maxLength={63} autocomplete="off"><button type="button" aria-label="Scan the venue’s Wi-Fi code" onClick={() => setScan(true)}><Icon name="qr-code" size={22} /></button></Text>
            </Field>
          )}
          {!wifi && <Field label="What should others know?"><Text value={note} onInput={setNote} maxLength={200} /></Field>}
          <div class="field">
            <span class="t-overline">Where</span>
            <div class="row" style={{ flexWrap: 'wrap' }}>{sign && <LocationSign where={sign} />}<button type="button" class="link" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</button></div>
            {editing && (
              <div class="grid2" style={{ paddingTop: '6px' }}>
                {meta.levels.length > 0 && <span class="input"><select aria-label="Level" value={where.level ?? ''} onChange={(e) => setWhere({ ...where, level: e.currentTarget.value || null })}><option value="">Level</option>{meta.levels.map((l) => <option key={l}>{l}</option>)}</select></span>}
                <span class="input"><select aria-label="Side" value={where.side ?? ''} onChange={(e) => setWhere({ ...where, side: (e.currentTarget.value || null) as DiscoveryWhere['side'] })}><option value="">Side</option><option value="landside">Landside</option><option value="airside">Airside</option></select></span>
                <span class="input" style={{ gridColumn: '1 / -1' }}><input aria-label="Near" placeholder="Near: Gate F4, Exit 13" maxLength={40} value={where.near ?? ''} onInput={(e) => { const near = e.currentTarget.value || null; setWhere({ ...where, near, side: near && /^gate /i.test(near) ? 'airside' : where.side }); }} /></span>
              </div>
            )}
          </div>
        </div>
        {wifi && (
          <>
            <Over>How did you get it?</Over>
            <div class="card list" role="radiogroup" aria-label="How did you get it?">
              {([['posted', 'Posted publicly', 'On a sign, menu or the venue’s own page. Shared as is.'], ['customer', 'Given to me as a customer', 'Only the method is shared, like “printed on the receipt”.']] as [Sharing, string, string][]).map(([v, t, d]) => (
                <button key={v} type="button" class="item" data-top role="radio" aria-checked={sharing === v} onClick={() => { setSharing(v); if (v === 'customer') setPassword(''); }}>
                  <span class="radio" data-on={sharing === v || undefined} /><span class="col grow g2"><span class="t-label-m">{t}</span><span class="t-body-s">{d}</span></span>
                </button>
              ))}
              <button type="button" class="item" data-top role="radio" aria-checked="false" disabled><span class="radio" /><span class="col grow g2"><span class="t-label-m">Personal or staff network</span><span class="t-body-s c3">Never shared or stored.</span></span></button>
            </div>
            {sharing === 'customer' && <div class="card pad"><Field label="How do customers get it?"><Text value={note} onInput={setNote} maxLength={120} placeholder="Printed on the receipt" /></Field></div>}
          </>
        )}
        <label class="dashed">
          {preview ? <img class="thumb" src={preview} alt="Your photo" /> : <Icon name="plus" size={20} />}
          <span class="t-body-s grow">{photo ? 'Photo added. It stays on this phone.' : 'Add a photo of the sign. Location data is removed and it stays on this phone.'}</span>
          <input class="visually-hidden" type="file" accept="image/*" capture="environment" onChange={(e) => { const f = pickedFile(e); if (f) void stripPhoto(f).then(setPhoto, () => setError('That photo could not be read.')); }} />
        </label>
        {error && <div role="alert"><Box tone="stale" icon="warning">{error}</Box></div>}
        <Button size="xl" block type="submit">Save to outbox</Button>
      </form>
      <p class="t-body-s c3 center">Dated to the month and signed with this device’s key. Nothing is sent until you choose.</p>
      {scan && <LazyScanner title="Point at the venue’s Wi-Fi code" onText={scanned} onClose={() => setScan(false)} />}
    </Screen>
  );
}

/* ---- M12 ---- */
export function Outbox() {
  const s = useStore((x) => x);
  const [busy, setBusy] = useState(false);
  const waiting = s.outbox.filter((d) => d.state === 'waiting');
  const link = REPO ? issueLink(REPO, s.outbox) : null;
  const n = waiting.length;
  const pillText = s.conn === 'portal' ? `Wi-Fi login page · ${n} waiting` : s.conn === 'online' ? `Back online · ${n} waiting` : `Offline · ${n} waiting`;
  const shareLink = async () => {
    const url = shareUrl(await pack({ v: 1, d: (waiting.length ? waiting : s.outbox).slice(0, 25).map(publicOf) }));
    if (!(await webShare({ title: 'Airport discoveries', url })) && (await copyText(url))) toast('Link copied.');
  };
  const send = async () => { setBusy(true); toast(await flush(true)); setBusy(false); };
  return (
    <Screen tab="share">
      <div class="split">
        <DataStatus state={s.conn === 'online' ? 'online' : s.conn === 'portal' ? 'portal' : 'none'}>{pillText}</DataStatus>
        {n > 0 && <Button kind="secondary" size="m" disabled={busy} onClick={() => void send()}>{busy ? 'Checking' : `Send ${n} pending`}</Button>}
      </div>
      <div class="head" data-tight><div class="split"><h1 class="t-h1">Share what you found</h1><a class="link" href="#/share/add">Add a discovery</a></div><p class="t-body-m c2">Discoveries wait here until you send them.</p></div>
      {s.outbox.length > 0 ? (
        <div class="card list">
          {s.outbox.map((d) => (
            <button key={d.id} type="button" class="item" data-tight onClick={() => set({ sheet: { kind: 'discovery', id: d.id } })}>
              <IconTile icon={CATEGORY[d.category].icon} />
              <span class="col grow g2"><span class="t-label-m wrap-any">{d.title}</span><span class="t-body-s">{subOf(d)}</span></span>
              <span class="t-mono-s c3">{d.state === 'opened' ? 'Opened' : d.sig ? 'Signed' : 'Unsigned'}</span>
            </button>
          ))}
        </div>
      ) : (
        <div class="card pad"><p class="t-body-m c2">Nothing waiting. Found a posted Wi-Fi password, a water fountain or a moved ATM? Add it here, with or without signal.</p></div>
      )}
      <Over>Send to</Over>
      <div class="card pad strong">
        <div class="row top" style={{ gap: '12px' }}>
          <Icon name="github-logo" size={24} />
          <div class="col grow g2"><span class="t-label-m">Everyone, through the public dataset</span><span class="t-body-s c2">{REPO ? `Opens a pre-filled GitHub issue; you tap Submit. Your username will show next to ${link?.included[0]?.airport ?? currentAirport(s, new Date()) ?? 'the airport'}.` : 'This copy of the app is not linked to a public repository yet. Share a link with a friend, or sync with your fork.'}</span></div>
        </div>
        {link ? <Button size="field" block href={link.url} external onClick={() => { void markOpened(link.included); }}>{link.left ? `Open pre-filled issue · ${link.included.length} of ${link.included.length + link.left}` : 'Open pre-filled issue'}</Button> : <Button size="field" block disabled>Open pre-filled issue</Button>}
      </div>
      <div class="card list">
        <Item icon="qr-code" title="A friend nearby" text="No internet needed. They scan with their camera." href="#/share/friend" />
        <Item icon="share-network" title="No GitHub account" text="Share a link. Anyone with an account can submit it." onClick={s.outbox.length ? () => void shareLink() : undefined} disabled={!s.outbox.length} />
        <Item icon="download-simple" title="Receive from a friend" text="Scan their code or paste their link." href="#/import" />
        <Item icon="map-pin" title="OpenStreetMap" text="Map facts only. Not in this version." disabled />
      </div>
    </Screen>
  );
}

export function DiscoverySheet({ d, onClose, onDelete }: { d: Discovery; onClose: () => void; onDelete: () => void }) {
  const [url, setUrl] = useState('');
  const photo = useMemo(() => (d.local?.photo ? URL.createObjectURL(d.local.photo) : ''), [d.id]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  useEffect(() => { void pack({ v: 1, d: [publicOf(d)] }).then((p) => setUrl(shareUrl(p))); }, [d.id]);
  return (
    <Sheet label={d.title} onClose={onClose}>
      <div class="col g4"><p class="t-overline c2">{CATEGORY[d.category].one} · {d.airport} · {d.month}</p><h2 class="t-h2 wrap-any">{d.title}</h2><p class="t-body-s c2">{subOf(d)}</p></div>
      {whereText(d.where) && <div class="row"><LocationSign where={whereText(d.where)} /></div>}
      {photo && <img src={photo} alt="Your photo of the sign" style={{ width: '100%', borderRadius: '10px' }} />}
      {url && <div class="qr-card"><Qr text={url} label="Code for a friend to scan" /><span class="t-mono-s">{d.sig ? 'Signed by this device' : 'Unsigned: this browser has no Ed25519'}</span></div>}
      <div class="btns">
        <Button kind="danger" size="field" icon="trash" onClick={onDelete}>Delete</Button>
        <Button kind="secondary" size="field" icon="link-simple" disabled={!url} onClick={() => { void webShare({ title: d.title, url }).then(async (ok) => { if (!ok && (await copyText(url))) toast('Link copied.'); }); }}>Share link</Button>
      </div>
    </Sheet>
  );
}

/* ---- M13 ---- */
interface JoinNet { id: string; name: string; password: string | null; posted: boolean; note: string; age: string; stale: boolean }
export function Friend({ wifi, tab }: { wifi: string | null; tab: string | null }) {
  const s = useStore((x) => x);
  const now = useNow();
  const ageOf = (r: MergedRecord | undefined) => { const f = r && claimFresh(r, 'password', now); return { age: f?.label.toLowerCase() ?? '', stale: f?.status === 'stale' }; };
  const nets: JoinNet[] = [
    ...s.outbox.filter((d) => d.wifi).map((d) => ({ id: d.id, name: d.wifi!.ssid, password: d.wifi!.password ?? null, posted: d.wifi!.sharing === 'posted', note: d.note, ...ageOf(d.op ? s.records[d.airport]?.[d.op.record_id] : undefined) })),
    ...Object.values(s.records).flatMap((m) => Object.values(m)).filter((r) => r.category === 'wifi_network' && r.claims.password?.scope === 'public_posted' && typeof r.claims.password.value === 'string' && !s.outbox.some((d) => d.op?.record_id === r.id))
      .map((r) => ({ id: r.id, name: String(r.claims.ssid?.value ?? r.name.value), password: String(r.claims.password!.value), posted: true, note: '', ...ageOf(r) })),
  ];
  const list = s.outbox;
  const [mode, setMode] = useState<'wifi' | 'found'>(tab === 'found' || (!nets.length && list.length) ? 'found' : 'wifi');
  const [pick, setPick] = useState(wifi ?? nets[0]?.id ?? '');
  const [url, setUrl] = useState('');
  const [count, setCount] = useState(0);
  useEffect(() => {
    void (async () => {
      let take = list.slice(0, 25), u = '';
      while (take.length) {
        u = shareUrl(await pack({ v: 1, d: take.map(publicOf) }));
        if (u.length <= QR_MAX) break;
        take = take.slice(0, -1);
      }
      setUrl(take.length ? u : '');
      setCount(take.length);
    })();
  }, [s.outbox]);
  const net = nets.find((x) => x.id === pick) ?? nets[0];
  const code = net && (net.password || net.posted) ? wifiCode(net.name, net.password) : null;
  return (
    <Screen bare gap={16}>
      <TopBar to="/share" title="Share with a friend" />
      <Segment label="What to share" value={mode} onPick={setMode} options={[['wifi', 'Join Wi-Fi'], ['found', `Discoveries · ${list.length}`]]} />
      {mode === 'wifi' ? (
        net ? (
          <>
            {nets.length > 1 && <span class="input"><select aria-label="Network" value={net.id} onChange={(e) => setPick(e.currentTarget.value)}>{nets.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></span>}
            {code ? (
              <>
                <div class="qr-card" data-stale={net.stale || undefined}><Qr text={code} label={`Code to join ${net.name}`} /><h1 class="t-h2">{net.name}</h1><span class="t-mono-s">{wifiCode(net.name, null).replace('T:nopass', net.password ? 'T:WPA' : 'T:nopass').replace(/;;$/, net.password ? ';P:••••;;' : ';;')}</span></div>
                <p class="t-body-m c2 center">Their camera joins the network directly. They don’t need this app.</p>
                {net.stale && <Box tone="stale" icon="warning">Posted passwords change often. This one was {net.age}. Look at the sign again before you use it.</Box>}
                <Box tone="aging" icon="shield-check">{net.password ? 'Shown because the venue posts this password publicly. For customer-only networks, friends see how to get it instead.' : 'An open network: there is no password to share.'}</Box>
              </>
            ) : (
              <>
                <div class="card pad"><h1 class="t-h2">{net.name}</h1><p class="t-body-m">{net.note || 'For customers. Ask the venue.'}</p></div>
                <Box tone="aging" icon="shield-check">This network is for customers, so its password was never stored. This is how to get it.</Box>
              </>
            )}
          </>
        ) : <div class="card pad"><p class="t-body-m c2">No posted Wi-Fi password on this phone yet. Add one when you see it on a sign or menu.</p><Button size="field" block icon="plus" href="#/share/add">Add a discovery</Button></div>
      ) : list.length && url ? (
        <>
          <div class="qr-card"><Qr text={url} label="Code with your discoveries" /><h1 class="t-h2">{count} {count === 1 ? 'discovery' : 'discoveries'}</h1><span class="t-mono-s">{url.length} characters{url.length > QR_COMFORT ? ' · hold steady, this is a dense code' : ''}</span></div>
          {count < list.length && <p class="t-body-s c2 center">{list.length - count} more did not fit in one code. Share the rest one at a time.</p>}
          <p class="t-body-m c2 center">Their camera opens the app with these inside the link. Nothing passes through a server.</p>
          <div class="btns"><Button kind="secondary" size="field" icon="copy" onClick={() => { void copyText(url).then((ok) => toast(ok ? 'Link copied.' : 'Copy is blocked here.')); }}>Copy link</Button><Button kind="secondary" size="field" icon="share-network" onClick={() => { void webShare({ title: 'Airport discoveries', url }).then((ok) => { if (!ok) toast('Sharing is not available here. Copy the link instead.'); }); }}>Share link</Button></div>
        </>
      ) : <div class="card pad"><p class="t-body-m c2">No discoveries yet.</p><Button size="field" block icon="plus" href="#/share/add">Add a discovery</Button></div>}
    </Screen>
  );
}

/* ---- import ---- */
interface Incoming { d: PublicDiscovery; signed: boolean | null; problems: Notice[]; known: boolean }
async function inspect(payload: string): Promise<Incoming[]> {
  const list = parsePayload(await unpack(payload));
  const s = get();
  return Promise.all(list.map(async (d) => {
    const ok = d.sig ? await verifyDiscovery(d) : null;
    let problems: Notice[] = [];
    if (ok === false) problems.push({ code: 'E_SIGNATURE', level: 'error', where: d.id, message: 'The signature does not match, so it was changed on the way.' });
    if (d.op) {
      const { changeSet, notices } = parseChangeSet({ schema: 'changeset/v1', airport: d.airport, created: `${d.month}-01T00:00:00Z`, author: { kind: 'crowd', name: 'friend' }, ops: [d.op] });
      problems.push(...notices, ...(changeSet ? changeSetNotices(changeSet, s.packs[d.airport]?.meta ?? null, s.records[d.airport] ?? {}) : []));
    }
    problems = problems.filter((p) => p.level === 'error');
    const known = !!d.op && s.overlay.some((e) => e.record_id === d.op!.record_id && e.op.op === d.op!.op);
    return { d, signed: ok, problems: known ? problems.filter((p) => p.code !== 'E_ID_EXISTS') : problems, known };
  }));
}

export function Import({ payload }: { payload: string | null }) {
  const s = useStore((x) => x);
  const [text, setText] = useState('');
  const [list, setList] = useState<Incoming[] | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [scan, setScan] = useState(false);
  const read = async (p: string | null) => {
    setError('');
    if (!p) { setError('That is not a share link from this app.'); return; }
    try { setList(await inspect(p)); setOff([]); } catch (e) { setList(null); setError((e as Error).message || 'This link holds nothing this app can read.'); }
  };
  useEffect(() => { if (payload && s.ready) void read(payload); }, [payload, s.ready]);
  const usable = (list ?? []).filter((i) => i.d.op && !i.problems.length && !i.known && !off.includes(i.d.id));
  const add = async () => {
    const now = new Date();
    await putEdits(usable.map((i) => makeEdit(i.d.op!, s.base[i.d.airport]?.[i.d.op!.record_id], 'friend', i.d.key ? `key ${i.d.key.slice(0, 6)}` : 'unsigned', now)));
    toast(`Added ${usable.length}. They show as “From a friend”.`);
    go(usable.length === 1 ? `/place/${usable[0]!.d.op!.record_id}` : '/find');
  };
  return (
    <Screen bare gap={16}>
      <TopBar to="/share" title="Receive from a friend" code="Works offline" />
      {!list && (
        <>
          <Head title="Add what a friend found" text="Scan the code on their screen, or paste their link. You see everything before it is added." />
          <Button size="xl" block icon="qr-code" onClick={() => setScan(true)}>Scan their code</Button>
          <form class="card pad" onSubmit={(e) => { e.preventDefault(); void read(payloadOf(text)); }}>
            <Field label="Or paste the link"><Text value={text} onInput={setText} mono placeholder="https://…/app/#d=…" /></Field>
            <Button kind="secondary" size="field" block type="submit" disabled={!text.trim()}>Open link</Button>
          </form>
        </>
      )}
      {error && <div role="alert"><Box tone="stale" icon="warning">{error}</Box></div>}
      {list && (
        <>
          <Head title={list.length === 1 ? 'One discovery from a friend' : `${list.length} discoveries from a friend`} text="Not checked by anyone else. It stays on this phone and is marked as theirs." />
          <div class="card list">
            {list.map((i) => {
              const on = usable.includes(i);
              return (
                <label key={i.d.id} class="item" data-top style={{ cursor: 'pointer' }}>
                  <IconTile icon={CATEGORY[i.d.category].icon} />
                  <span class="col grow g4" style={{ alignItems: 'flex-start' }}>
                    <span class="t-label-m wrap-any">{i.d.title}</span>
                    <span class="t-body-s">{i.d.airport} · {subOf(i.d)}</span>
                    {whereText(i.d.where) && <LocationSign where={whereText(i.d.where)} />}
                    <span class={`t-mono-s ${i.signed ? 'c-fresh' : 'c3'}`}>{i.signed ? 'Signature matches' : i.signed === null ? 'Unsigned' : 'Signature does not match'} · {tripDate(`${i.d.month}-01`).split(' ').at(-1)} {i.d.month.slice(0, 4)}</span>
                    {i.problems.map((p) => <span key={p.code} class="t-body-s c-stale">{p.code === 'E_AIRPORT_UNKNOWN' ? `Download ${i.d.airport} first, then open this link again.` : p.message}</span>)}
                    {i.known && <span class="t-body-s c3">Already on this phone</span>}
                    {!i.d.op && <span class="t-body-s c3">A note only. Nothing to add.</span>}
                  </span>
                  <input class="visually-hidden" type="checkbox" aria-label={i.d.title} checked={on} disabled={!!i.problems.length || i.known || !i.d.op} onChange={() => setOff(off.includes(i.d.id) ? off.filter((x) => x !== i.d.id) : [...off, i.d.id])} />
                  <span class="toggle" data-on={on || undefined} aria-hidden="true">{on && <Icon name="check" size={16} />}</span>
                </label>
              );
            })}
          </div>
          <Button size="xl" block disabled={!usable.length} onClick={() => void add()}>{usable.length ? `Add ${usable.length} to this phone` : 'Nothing to add'}</Button>
          <Button kind="ghost" size="xl" block onClick={() => { setList(null); go('/import'); }}>Cancel</Button>
        </>
      )}
      {scan && <LazyScanner title="Point at your friend’s code" onText={(t) => { setScan(false); void read(payloadOf(t)); }} onClose={() => setScan(false)} />}
    </Screen>
  );
}
