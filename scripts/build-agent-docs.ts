/* Markdown copies of the agent guides for chat models that can only open a URL. Written to public/agents, listed in public/llms.txt. */
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BRIEF } from '../src/lib/agents-brief';
import { list, read, ROOT } from './data';

const out = resolve(ROOT, 'public/agents');
rmSync(out, { recursive: true, force: true });
mkdirSync(resolve(out, 'schema'), { recursive: true });
/** Only the part about the data: a chat model has no repository to change. */
const guide = read('AGENTS.md').replace(/\r\n/g, '\n').split('\n---\n')[0]!.replace(/^If you were asked to change the app.*\n\n/m, '').replace(/\]\(TAKEDOWN\.md\)/, '](takedown.md)');
writeFileSync(resolve(out, 'agents.md'), guide);
writeFileSync(resolve(out, 'brief.md'), `# Brief for a chat model\n\nUse this when you have no repository, only a browser. Answer with one JSON object. The person who asked you imports it in the app, sees every change next to your quote, and decides.\n\n${BRIEF}\n`);
writeFileSync(resolve(out, 'data.md'), read('data/AGENTS.md'));
writeFileSync(resolve(out, 'failure-playbook.md'), read('.claude/skills/verify-airport/references/failure-playbook.md'));
writeFileSync(resolve(out, 'takedown.md'), read('TAKEDOWN.md').replace(/\[takedown issue\]\([^)]*\)/, 'takedown issue in the repository'));
for (const f of list('schema')) cpSync(resolve(ROOT, 'schema', f), resolve(out, 'schema', f));
