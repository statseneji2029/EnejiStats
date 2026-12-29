/**
 * Time limits on the admin dashboard, worked out from records the dashboard has already loaded.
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
import { opsApi } from '../api';

const CLOSED = ['cancelled', 'canceled', 'rejected', 'declined', 'completed', 'complete', 'approved', 'expired', 'closed', 'refunded'];
const IN_WORK = ['assigned', 'accepted', 'in_progress', 'pending_approval', 'pending_validation'];

/** Paid stats requests that still have no officer: they are cancelled and refunded at kick-off. */
export function useAdminDeadlines(enabled: boolean, goTab: (tab: any, view?: string) => void): Deadline[] {
  const minute = useMinute();
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const load = () => {
      if (document.hidden) return;
      opsApi.statsRequests(1, 200, controller.signal)
        .then((result: any) => {
          const list = Array.isArray(result) ? result : result?.requests ?? result?.data ?? result?.items ?? [];
          setRows(Array.isArray(list) ? list : []);
        })
        .catch(() => { /* Operations › Stats requests reports loading problems */ });
    };
    load();
    const timer = window.setInterval(load, 180000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [enabled]);

  return useMemo(() => {
    const now = Date.now();
    const groups = new Map<string, { at: number; fixture: string; count: number }>();
    for (const row of rows) {
      const status = text(row.status).toLowerCase().replace(/[\s-]+/g, '_');
      if (CLOSED.includes(status) || IN_WORK.includes(status) || row.assigned_dco_id) continue;
      const at = toInstant(row.kickoff_at) ?? kickoffInstant(row.match_date ?? row.event_date, row.match_time, row.match_timezone);
      if (at === null || at <= now || at - now > 3 * DAY) continue;
      const fixture = [text(row.home_team), text(row.away_team)].filter(Boolean).join(' vs ') || 'Match not set';
      const key = text(row.match_id) || `${fixture}:${at}`;
      const group = groups.get(key) ?? { at, fixture, count: 0 };
      group.count += 1;
      groups.set(key, group);
    }
    return [...groups].map(([key, group]): Deadline => ({
      id: `assign:${key}:${group.at}`, icon: 'fa-user-plus', at: group.at,
      title: `${group.count} stats ${group.count === 1 ? 'request needs' : 'requests need'} an officer: ${group.fixture}`,
      detail: 'A request with no officer at kick-off is cancelled and its tokens are returned.',
      actionLabel: 'Assign', onOpen: () => goTab('operations'),
    }));
  }, [rows, goTab, minute]);
}
