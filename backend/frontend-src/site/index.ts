/**
 * EnejiStats public site — Vite entry point.
 *
 * The server renders each visitor page as a thin shell (templates/_site_base.html) with the
 * search-engine content already in the HTML. This entry reads which page it is on and loads
 * only that page's code, so every page shares one small cached runtime.
 */
import './site.css';

const PAGES: Record<string, () => Promise<unknown>> = {
  index: () => import('./pages/index/index.page'),
  about: () => import('./pages/about/about.page'),
  browse: () => import('./pages/browse/browse.page'),
  leaderboard: () => import('./pages/leaderboard/leaderboard.page'),
  competitions: () => import('./pages/competitions/competitions.page'),
  contact: () => import('./pages/contact/contact.page'),
  pricing: () => import('./pages/pricing/pricing.page'),
  'player-profile': () => import('./pages/player-profile/player-profile.page'),
  'club-profile': () => import('./pages/club-profile/club-profile.page'),
  login: () => import('./pages/login/login.page'),
  'forgot-password': () => import('./pages/forgot-password/forgot-password.page'),
  register: () => import('./pages/register/register.page'),
  cookies: () => import('./pages/cookies/cookies.page'),
  'privacy-terms': () => import('./pages/privacy-terms/privacy-terms.page'),
  'terms-privacy': () => import('./pages/terms-privacy/terms-privacy.page'),
};

const page = document.documentElement.dataset.page ?? '';
const load = PAGES[page];

const mount = document.getElementById('app');

/** Puts the server-rendered content back and explains that the page is not interactive. */
function showFailure(served: Node[]): void {
  if (!mount) return;
  mount.replaceChildren(...served);
  const notice = document.createElement('div');
  notice.className = 'site-load-error';
  notice.setAttribute('role', 'alert');
  const text = document.createElement('span');
  text.textContent = 'This page could not finish loading. Check your connection and try again.';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = 'Reload';
  retry.addEventListener('click', () => window.location.reload());
  notice.append(text, retry);
  mount.prepend(notice);
}

if (load && mount) {
  // The page renders into an empty mount point. Its script is already preloaded by the HTML,
  // so the served content is only removed for the moment it takes to run.
  const served = Array.from(mount.childNodes);
  mount.replaceChildren();
  load()
    .then(() => document.documentElement.classList.add('site-ready'))
    .catch(() => showFailure(served));
}
