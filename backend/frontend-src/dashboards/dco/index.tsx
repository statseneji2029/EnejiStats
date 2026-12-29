/** EnejiStats DCO Dashboard — Vite entry point. Mounts into the thin FastAPI shell (#app). */
import { render } from 'preact';
import DcoApp from './DcoApp';
import './styles/dashboard.css';
import './dco.css';
import './styles/theme-dark.css';

const mount = document.getElementById('app');
if (mount) {
  mount.textContent = '';
  render(<DcoApp />, mount);
}
