/**
 * PlayerInsights — the heatmap and the career history of one player, from the approved public
 * match records (GET /api/public/players/{id}). Self-contained: one fetch, real data only.
 * Positions follow the platform rule: start position outside the bracket, later ones inside.
 */
import { useEffect, useState } from 'preact/hooks';
import CareerHistory from './CareerHistory';
import Heatmap from './Heatmap';

type Dict = Record<string, any>;
type State = { status: 'loading' | 'ready' | 'error'; matches: Dict[]; history: Dict | null };

export default function PlayerInsights({ playerId, playerName }: { playerId: string; playerName?: string }) {
  const [state, setState] = useState<State>({ status: 'loading', matches: [], history: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!playerId) { setState({ status: 'error', matches: [], history: null }); return undefined; }
    const controller = new AbortController();
    setState({ status: 'loading', matches: [], history: null });
    fetch(`/api/public/players/${encodeURIComponent(playerId)}`, { credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' }, signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error(String(response.status)); return response.json(); })
      .then((body) => {
        const data: Dict = body?.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body ?? {};
        const matches = [data.matches, data.match_data, data.matchData].find(Array.isArray) ?? [];
        setState({ status: 'ready', matches, history: data.career_history ?? data.careerHistory ?? null });
      })
      .catch(() => { if (!controller.signal.aborted) setState({ status: 'error', matches: [], history: null }); });
    return () => controller.abort();
  }, [playerId, attempt]);

  if (state.status === 'loading') return <p class="epi-note" role="status" aria-live="polite"><i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i> Loading heatmap and career history…</p>;
  if (state.status === 'error') {
    return (
      <p class="epi-note" role="alert">
        The heatmap and career history could not be loaded.{' '}
        <button type="button" class="epi-retry" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
      </p>
    );
  }
  return (
    <div class="epi">
      <Heatmap matches={state.matches} title="Heatmap & Actions" playerName={playerName} showMatch defaultOpen={state.matches.length > 0} />
      <CareerHistory history={state.history} playerName={playerName} />
    </div>
  );
}
