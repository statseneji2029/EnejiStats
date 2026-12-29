/** EnejiStats Player Dashboard — Vite entry point. Mounts into the thin FastAPI shell (#app). */
import { render } from 'preact';
import PlayerApp from './PlayerApp';
import './styles/dashboard.css';
import './player.css';
import './styles/theme-dark.css';

const mount = document.getElementById('app');
if (mount) {
  mount.textContent = '';
  render(<PlayerApp />, mount);
}
