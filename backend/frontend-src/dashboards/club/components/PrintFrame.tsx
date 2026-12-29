/**
 * PrintHeader / PrintFooter — the branded EnejiStats letterhead and footer that
 * frame every printed club page (profile, statistics, squad list). Hidden on
 * screen; shown by the print rules in club.css.
 */
import { useDashboard } from '../state/useClubDashboard';
import { clubLevel, clubName, clubUid } from '../lib/format';

export function PrintHeader({ title }: { title: string }) {
  const { data, uid } = useDashboard();
  const club = data.club;
  return (
    <div class="print-header">
      <div class="print-header-top">
        <div>
          <div class="print-header-logo">Eneji<span>Stats</span></div>
          <div class="print-header-tagline">Africa's Football Intelligence Platform</div>
        </div>
        <span class="print-header-confidential">CONFIDENTIAL</span>
      </div>
      <div class="print-header-player">{clubName(club)} — {title}{clubLevel(club) ? ` — ${clubLevel(club)}` : ''} — ID: {clubUid(club) || uid}</div>
    </div>
  );
}

export function PrintFooter() {
  return (
    <div class="print-footer">
      <div class="print-footer-brand">EnejiStats</div>
      <div class="print-footer-contacts">
        <span class="print-footer-contact"><i class="fas fa-mobile-screen-button" aria-hidden="true"></i><span>+2348083940039</span></span>
        <span class="print-footer-contact"><i class="fas fa-phone" aria-hidden="true"></i><span>+2347065556569</span></span>
        <span class="print-footer-contact"><i class="fas fa-envelope" aria-hidden="true"></i><span>enejistats@gmail.com</span></span>
        <span class="print-footer-contact"><i class="fas fa-globe" aria-hidden="true"></i><span>www.enejistats.com</span></span>
      </div>
      <div class="print-footer-disclaimer">Africa's Football Intelligence Platform · Generated {new Date().toLocaleDateString('en-GB')}</div>
    </div>
  );
}
