/** EnejiStats Scout Dashboard — Vite entry point. Mounts into the thin FastAPI shell (#app). */
import { render } from 'preact';
import ScoutApp from './ScoutApp';
import './styles/dashboard.css';
import './styles/base.css';
import './styles/kit.css';
import './scout.css';
import './styles/theme-dark.css';

const mount = document.getElementById('app');
if (mount) {
  mount.textContent = '';
  render(<ScoutApp />, mount);
}
