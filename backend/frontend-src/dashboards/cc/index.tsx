/** EnejiStats Customer Care Dashboard — Vite entry point. Mounts into the thin FastAPI shell (#app). */
import { render } from 'preact';
import CcApp from './CcApp';
import './styles/dashboard.css';
import './styles/base.css';
import './styles/kit.css';
import './cc.css';
import './styles/theme-dark.css';

const mount = document.getElementById('app');
if (mount) {
  mount.textContent = '';
  render(<CcApp />, mount);
}
