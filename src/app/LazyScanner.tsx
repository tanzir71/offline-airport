import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';

interface Props { title: string; onText: (t: string) => void; onClose: () => void }
/** The camera code is only fetched when someone scans. It is in the precache, so it opens offline too. */
export function LazyScanner(p: Props) {
  const [C, setC] = useState<ComponentType<Props> | null>(null);
  useEffect(() => { void import('./Scanner').then((m) => setC(() => m.default)); }, []);
  return C ? <C {...p} /> : null;
}
