/** EnejiStats Communications Officer Dashboard — Vite entry point. Mounts into the thin FastAPI shell (#app). */
import { render } from 'preact';
import CoApp from './CoApp';
import './styles/dashboard.css';
import './styles/base.css';
import './styles/kit.css';
import './co.css';
import './styles/theme-dark.css';

const mount = document.getElementById('app');
if (mount) {
  mount.textContent = '';
  render(<CoApp />, mount);
}
