export type FreshStatus = 'verified' | 'aging' | 'stale' | 'unverified' | 'disputed';

export interface FreshnessProps {
  status: FreshStatus;
  label: string;
  /** Opens the evidence sheet (M10). Without it the pill is static. */
  onOpen?: () => void;
  about?: string;
}

const WORD: Record<FreshStatus, string> = {
  verified: 'Verified', aging: 'Aging', stale: 'Stale', unverified: 'Unverified', disputed: 'Disputed',
};

export function Freshness({ status, label, onOpen, about }: FreshnessProps) {
  const inner = (
    <>
      <span class="meter" aria-hidden="true"><i /><i /><i /><i /></span>
      <span>{label}</span>
    </>
  );
  if (!onOpen) return <span class="fresh" data-status={status}>{inner}</span>;
  return (
    <button
      type="button"
      class="fresh"
      data-status={status}
      aria-label={`${WORD[status]}. ${label}. Show evidence${about ? ` for ${about}` : ''}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onOpen(); }}
    >
      {inner}
    </button>
  );
}
