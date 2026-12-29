/** EnejiStats Admin Dashboard — Vite entry point. Mounts into the thin FastAPI shell (#app). */
import { render } from 'preact';
import AdminApp from './AdminApp';
import './styles/dashboard.css';
import './admin.css';
import './styles/theme-dark.css';

const mount = document.getElementById('app');
if (mount) {
  mount.textContent = '';
  render(<AdminApp />, mount);
}
