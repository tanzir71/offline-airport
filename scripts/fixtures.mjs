// Runs a command against the sample data in tests/fixtures/data instead of the real data in data/.
import { spawnSync } from 'node:child_process';
const r = spawnSync(process.argv.slice(2).join(' '), { stdio: 'inherit', shell: true, env: { ...process.env, OA_DATA: 'tests/fixtures/data' } });
process.exit(r.status ?? 1);
