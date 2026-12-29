/** EnejiStats Agent Dashboard — Vite entry point. Mounts into the thin FastAPI shell (#app). */
import { render } from 'preact';
import AgentApp from './AgentApp';
import './styles/dashboard.css';
import './styles/base.css';
import './styles/kit.css';
import './agent.css';
import './styles/theme-dark.css';

const mount = document.getElementById('app');
if (mount) {
  mount.textContent = '';
  render(<AgentApp />, mount);
}
