import arrow from '../assets/logo/arrival-arrow.svg';
import baseline from '../assets/logo/baseline.svg';
import appArrow from '../assets/logo/app-arrival-arrow.svg';
import appBaseline from '../assets/logo/app-baseline.svg';

export function Logo({ tone = 'ink' }: { tone?: 'ink' | 'ivory' }) {
  return (
    <span class="logo" data-tone={tone}>
      <span class="logo-mark" aria-hidden="true">
        <img class="arrow" src={arrow} alt="" />
        <img class="base" src={baseline} alt="" />
      </span>
      <span class="logo-word">Offline Airport</span>
    </span>
  );
}

export function AppIcon() {
  return (
    <span class="app-icon" role="img" aria-label="Offline Airport">
      <img class="arrow" src={appArrow} alt="" />
      <img class="base" src={appBaseline} alt="" />
    </span>
  );
}
