/* The public path: a pre-filled GitHub issue form. The traveller reads it and taps Submit on github.com. */
import { CATEGORY } from './labels';
import { publicOf, type Discovery } from './discovery';

/** GitHub does not document a limit; addresses past about 8 KB are refused. */
export const MAX_URL = 7000;
export interface IssueLink { url: string; included: Discovery[]; left: number }

function build(repo: string, list: Discovery[]): string {
  const airport = list[0]!.airport;
  const one = list.length === 1 ? list[0]! : null;
  const q = new URLSearchParams({
    template: 'discovery.yml',
    title: one ? `[${airport}] ${one.title}` : `[${airport}] ${list.length} discoveries`,
    airport,
    category: one ? CATEGORY[one.category].one : 'Several',
    month: list[0]!.month,
    summary: list.map((d) => `${CATEGORY[d.category].one}: ${d.title}${d.note ? ` (${d.note})` : ''}`).join('\n'),
    payload: JSON.stringify(list.map(publicOf)),
  });
  return `https://github.com/${repo}/issues/new?${q}`;
}
/** One airport per issue, as many discoveries as fit. */
export function issueLink(repo: string, outbox: Discovery[]): IssueLink | null {
  const waiting = outbox.filter((d) => d.state === 'waiting');
  const first = waiting[0] ?? outbox[0];
  if (!first) return null;
  const same = (waiting.length ? waiting : outbox).filter((d) => d.airport === first.airport);
  let included = [first];
  let url = build(repo, included);
  for (const d of same.slice(1)) {
    const next = build(repo, [...included, d]);
    if (next.length > MAX_URL) break;
    included = [...included, d];
    url = next;
  }
  return { url, included, left: (waiting.length ? waiting : outbox).length - included.length };
}
