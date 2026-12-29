/**
 * Time limits on the data collection officer dashboard, worked out from records the dashboard has already loaded.
 * Nothing here is invented: an item exists only while its record does, and it disappears when the time has passed.
 * Shown by components/DeadlineCenter.tsx (header list and early warnings).
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { DAY } from '../components/Countdown';
import { assignmentStage } from '../tabs/assignments/logic';
import type { Assignment } from '../types';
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

const fixtureOf = (row: Row): string => `${text(row.homeTeam) || 'Home'} vs ${text(row.awayTeam) || 'Away'}`;
const subject = (row: Row): string => (row.kind === 'player' && text(row.playerName) ? `${text(row.playerName)}, ${fixtureOf(row)}` : fixtureOf(row));

/**
 * One item per assignment: the stage the officer is at (respond, arrive, kick-off, submit — see
 * tabs/assignments/logic.ts). The next stage appears only when the one before it is done or over.
 */
export function useDcoDeadlines(assignments: Assignment[], goTab: (tab: any, subTab?: string) => void, mountedIds: string[] = []): Deadline[] {
  const minute = useMinute();
  const mounted = mountedIds.join(',');
  return useMemo(() => {
    const out: Deadline[] = [];
    for (const row of assignments ?? []) {
      const stage = assignmentStage(row, mountedIds.includes(row.id));
      if (!stage || (stage.key !== 'respond' && stage.at - Date.now() > DAY)) continue;
      out.push({
        id: `assignment-${stage.key}:${text(row.id) || fixtureOf(row)}:${stage.at}`, icon: stage.icon, at: stage.at,
        title: `${stage.title}: ${subject(row)}`, detail: stage.detail,
        actionLabel: stage.tab === 'tracker' ? 'Open tracker' : 'Open assignment', onOpen: () => goTab(stage.tab),
      });
    }
    return out;
  }, [assignments, goTab, minute, mounted]);
}
