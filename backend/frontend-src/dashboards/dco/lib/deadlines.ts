/**
 * Time limits on the data collection officer dashboard, worked out from records the dashboard has already loaded.
 * Nothing here is invented: an item exists only while its record does, and it disappears when the time has passed.
 * Shown by components/DeadlineCenter.tsx (header list and early warnings).
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { DAY } from '../components/Countdown';
import { kickoffOf } from './format';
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

/** Assignments: answer before kick-off; tracking opens 30 minutes before and closes 5 hours after (tabs/assignments/logic.ts). */
export function useDcoDeadlines(assignments: Row[], goTab: (tab: any, subTab?: string) => void): Deadline[] {
  const minute = useMinute();
  return useMemo(() => {
    const now = Date.now();
    const out: Deadline[] = [];
    for (const row of assignments ?? []) {
      // The same kick-off the tracking window uses (tabs/assignments/logic.ts).
      const kickoff = row.matchTime ? kickoffOf(row.matchDate, row.matchTime)?.getTime() ?? null : null;
      if (kickoff === null) continue;
      const id = text(row.id) || `${fixtureOf(row)}:${kickoff}`;
      if (row.status === 'assigned' && kickoff > now) {
        out.push({
          id: `assignment-answer:${id}:${kickoff}`, icon: 'fa-reply', at: kickoff,
          title: `Answer this assignment: ${subject(row)}`,
          detail: 'Accept or decline before kick-off. An unanswered assignment expires and the work goes to another officer.',
          actionLabel: 'Open assignment', onOpen: () => goTab('assignments'),
        });
      } else if (row.status === 'accepted' || row.status === 'in_progress' || row.status === 'rejected') {
        const opens = kickoff - 30 * 60000, closes = kickoff + 5 * 3600000;
        if (now < opens && opens - now <= DAY) {
          out.push({
            id: `tracking-opens:${id}:${opens}`, icon: 'fa-play', at: opens,
            title: `Tracking opens: ${subject(row)}`,
            detail: 'Be at the venue with location switched on. Tracking opens 30 minutes before kick-off.',
            actionLabel: 'Open assignment', onOpen: () => goTab('assignments'),
          });
        } else if (now >= opens && now < closes) {
          out.push({
            id: `tracking-closes:${id}:${closes}`, icon: 'fa-flag-checkered', at: closes,
            title: `${row.status === 'rejected' ? 'Corrections due' : 'Submit the statistics'}: ${subject(row)}`,
            detail: 'The tracking window closes 5 hours after kick-off. Statistics cannot be submitted after that.',
            actionLabel: 'Open tracker', onOpen: () => goTab('tracker'),
          });
        }
      }
    }
    return out;
  }, [assignments, goTab, minute]);
}
