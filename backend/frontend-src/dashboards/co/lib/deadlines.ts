/**
 * Time limits on the communications dashboard, worked out from records the dashboard has already loaded.
 * Nothing here is invented: an item exists only while its record does, and it disappears when the time has passed.
 * Shown by components/DeadlineCenter.tsx (header list and early warnings).
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { DAY, toInstant } from '../components/Countdown';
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
import { competitionApi } from '../api';

/** Published competitions whose registration closes within two weeks. */
export function useCoDeadlines(enabled: boolean, version: unknown, goTab: (tab: any, view?: string) => void): Deadline[] {
  const minute = useMinute();
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    competitionApi.list(controller.signal)
      .then((result) => setRows(Array.isArray(result?.competitions) ? result.competitions : []))
      .catch(() => { /* the Competitions tab reports loading problems */ });
    return () => controller.abort();
  }, [enabled, version]);

  return useMemo(() => {
    const now = Date.now();
    const out: Deadline[] = [];
    for (const row of rows) {
      const status = text(row.status).toLowerCase();
      if (['draft', 'closed', 'cancelled', 'canceled', 'completed', 'archived'].includes(status)) continue;
      const at = toInstant(row.deadline);
      if (at === null) continue;
      const end = /T\d/.test(text(row.deadline)) ? at : at + DAY - 1000;
      if (end <= now || end - now > 14 * DAY) continue;
      out.push({
        id: `registration:${text(row.id)}:${end}`, icon: 'fa-trophy', at: end,
        title: `Registration closes: ${text(row.name) || 'competition'}`,
        detail: 'Teams can register until the deadline. Extend it from the competition if more time is needed.',
        actionLabel: 'Open competitions', onOpen: () => goTab('competitions'),
      });
    }
    return out;
  }, [rows, goTab, minute]);
}
