import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../../scripts/data';
import { issueLink } from '../../src/lib/issue';
import type { Discovery } from '../../src/lib/discovery';

const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const plain = (s: string) => s.replace(/\*\*(R\d+)\*\*/g, '$1').replace(/`/g, '').replace(/\s+/g, ' ');
const flows = readdirSync(resolve(ROOT, '.github/workflows')).map((f) => [f, read(`.github/workflows/${f}`)] as const);

describe('agent guide', () => {
  it('says what the landing page says it says', () => {
    const shown = /<pre[^>]*aria-label="Part of AGENTS\.md">([\s\S]*?)<\/pre>/.exec(read('index.html'))![1]!;
    const guide = plain(read('AGENTS.md'));
    const lines = shown.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').split('\n').map((l) => l.trim()).filter(Boolean);
    expect(lines.length).toBeGreaterThan(8);
    for (const l of lines) expect(guide).toContain(plain(l.replace(/\.$/, '')));
  });
  it('is what CLAUDE.md and GEMINI.md point at', () => {
    expect(read('CLAUDE.md')).toBe('@AGENTS.md\n');
    expect(read('GEMINI.md')).toBe('@AGENTS.md\n');
  });
  it('keeps the skill within the limits of the format', () => {
    const skill = read('.claude/skills/verify-airport/SKILL.md');
    const [, name, description] = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(skill)!;
    expect(name).toBe('verify-airport');
    expect(description!.length).toBeLessThanOrEqual(1024);
    expect(skill.split('\n').length).toBeLessThan(500);
  });
  it('has no dead link between its files', () => {
    for (const f of ['README.md', 'AGENTS.md', 'ATTRIBUTION.md', 'TAKEDOWN.md', 'SECURITY.md', 'data/AGENTS.md']) {
      for (const [, to] of read(f).matchAll(/\]\(((?!https?:|#|\.\.\/\.\.\/)[^)]+)\)/g)) expect(existsSync(resolve(ROOT, dirname(f), to!)), `${f} -> ${to}`).toBe(true);
    }
  });
});

describe('issue form', () => {
  it('has a field for everything the app fills in', () => {
    const form = read('.github/ISSUE_TEMPLATE/discovery.yml');
    const ids = [...form.matchAll(/^    id: (\w+)$/gm)].map((m) => m[1]);
    const d = { id: '11111111', schema: 'discovery/v1', airport: 'IST', category: 'water', month: '2026-12', title: 'Tap', note: '', where: { level: null, side: null, near: null, terminal: null }, op: null, key: '', sig: '', state: 'waiting' } as Discovery;
    const q = new URL(issueLink('someone/repo', [d])!.url).searchParams;
    expect(existsSync(resolve(ROOT, '.github/ISSUE_TEMPLATE', q.get('template')!))).toBe(true);
    for (const k of q.keys()) if (k !== 'template' && k !== 'title') expect(ids).toContain(k);
  });
});

describe('workflows', () => {
  it('pin every action to a commit and never run untrusted code with secrets', () => {
    expect(flows.map(([f]) => f).sort()).toEqual(['ingest-issue.yml', 'pages.yml', 'validate.yml']);
    for (const [f, y] of flows) {
      for (const [, ref] of y.matchAll(/uses: (\S+)/g)) expect(ref, f).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
      expect(y, f).not.toMatch(/pull_request_target|secrets\.(?!GITHUB_TOKEN)/);
      expect(y, f).toMatch(/^permissions:/m);
    }
  });
  it('never put issue or pull request text into a command', () => {
    for (const [f, y] of flows) {
      const runs = [...y.matchAll(/\n( +)(?:- )?run: (?:\|\n((?:\1 +.*\n|\n)+)|(.+)\n)/g)].map((m) => m[2] ?? m[3] ?? '');
      expect(runs.length, f).toBeGreaterThan(1);
      for (const r of runs) expect(r, f).not.toContain('${{');
    }
  });
});
