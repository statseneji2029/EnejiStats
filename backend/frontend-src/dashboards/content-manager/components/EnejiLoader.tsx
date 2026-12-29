/**
 * EnejiLoader — the faded, gently breathing EnejiStats brand mark.
 *
 * Shown during first paint, lazy tab switches and live FastAPI requests.
 * Animates opacity and transform only, and stands still when the visitor
 * prefers reduced motion (see content-manager.css).
 */
import { bootstrap } from '../api';

export interface EnejiLoaderProps {
  /** Short status line announced to screen readers and shown under the mark. */
  label?: string;
  /** `page` fills the viewport, `section` fills a tab, `inline` sits inside a card. */
  variant?: 'page' | 'section' | 'inline';
}

export default function EnejiLoader({ label = 'Loading…', variant = 'section' }: EnejiLoaderProps) {
  return (
    <div class={`eneji-loader eneji-loader--${variant}`} role="status" aria-live="polite" aria-busy="true">
      <div class="eneji-loader__mark" aria-hidden="true">
        <img class="eneji-loader__logo" src={bootstrap.brandLogo} alt="" width="96" height="96" decoding="async" />
        <div class="eneji-loader__word">Eneji<span>Stats</span></div>
      </div>
      <div class="eneji-loader__label">{label}</div>
    </div>
  );
}
