/**
 * Time limits on the supervisor dashboard, worked out from records the dashboard has already loaded.
 * Nothing here is invented: an item exists only while its record does, and it disappears when the time has passed.
 * Shown by components/DeadlineCenter.tsx (header list and early warnings).
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { DAY, kickoffInstant, toInstant } from '../components/Countdown';
import type { Deadline } from '../components/DeadlineCenter';

type Row = Record<string, any>;
const text = (value: unknown): string => String(value ?? '').trim();

/** Re-evaluates the list every minute so finished items drop out and upcoming ones appear. */
function useMinute(): number {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    const timer = window.setInterval(() => setMinute(Math.floor(Date.now() / 60000)), 30000);
    return () => window.clearInterval(timer);
  }, []);
  return minute;
}
import { operationsApi } from '../api';

/** Upcoming matches that still have requests without an officer: they must be covered before kick-off. */
export function useSupervisorDeadlines(uid: string | null, version: unknown, goTab: (tab: any, view?: string) => void): Deadline[] {
  const minute = useMinute();
  const [matches, setMatches] = useState<Row[]>([]);
  useEffect(() => {
    if (!uid) return undefined;
    const controller = new AbortController();
    const load = () => {
      if (document.hidden) return;
      operationsApi.overview(uid, controller.signal)
        .then((overview) => setMatches(Array.isArray(overview?.upcoming) ? overview.upcoming : []))
        .catch(() => { /* the Overview tab reports loading problems; the list simply stays as it was */ });
    };
    load();
    const timer = window.setInterval(load, 120000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [uid, version]);

  return useMemo(() => {
    const now = Date.now();
    const out: Deadline[] = [];
    for (const row of matches) {
      const at = toInstant(row.kickoff) ?? kickoffInstant(row.match_date, row.match_time);
      const waiting = Number(row.coverage?.waiting ?? 0);
      if (at === null || at <= now || !(waiting > 0) || at - now > 3 * DAY) continue;
      const fixture = `${text(row.home_team) || 'Home'} vs ${text(row.away_team) || 'Away'}`;
      out.push({
        id: `cover:${text(row.match_id) || fixture}:${at}`, icon: 'fa-user-plus', at,
        title: `${waiting} ${waiting === 1 ? 'request needs' : 'requests need'} an officer: ${fixture}`,
        detail: 'Requests with no officer at kick-off are cancelled and refunded. Assign an officer who can reach the venue.',
        actionLabel: 'Open matches', onOpen: () => goTab('matches'),
      });
    }
    return out;
  }, [matches, goTab, minute]);
}
