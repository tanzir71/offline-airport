import type { Category, ChangeOp } from './types';

/** Something the traveller found. Dated to the month and signed by this device's key. */
export interface Discovery {
  id: string;
  schema: 'discovery/v1';
  airport: string;
  category: Category;
  month: string;
  title: string;
  note: string;
  where: { level: string | null; side: 'airside' | 'landside' | null; near: string | null; terminal: string | null };
  op: ChangeOp | null;
  wifi?: { ssid: string; sharing: 'posted' | 'customer'; password?: string };
  key: string;
  sig: string;
  state: 'waiting' | 'opened';
  /** Local only: never exported, never in the signed body. */
  local?: { photo?: Blob };
}
