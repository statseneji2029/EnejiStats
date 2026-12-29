/** EnejiStats Club Dashboard — Vite entry point. Mounts into the thin FastAPI shell (#app). */
import { render } from 'preact';
import ClubApp from './ClubApp';
import './styles/dashboard.css';
import './club.css';
import './styles/theme-dark.css';

const mount = document.getElementById('app');
if (mount) {
  mount.textContent = '';
  render(<ClubApp />, mount);
}
