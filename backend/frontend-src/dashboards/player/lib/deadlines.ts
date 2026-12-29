/**
 * Time limits on the player dashboard, worked out from records the dashboard has already loaded.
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

const CLOSED = ['cancelled', 'canceled', 'rejected', 'declined', 'completed', 'complete', 'approved', 'expired', 'closed', 'refunded'];
const IN_WORK = ['assigned', 'accepted', 'in_progress', 'pending_approval', 'pending_validation'];

/** Open stats requests: an officer must be assigned before kick-off, or the request is cancelled and refunded. */
function requestDeadlines(requests: Row[], now: number, open: () => void): Deadline[] {
  const out: Deadline[] = [];
  for (const row of requests) {
    const status = text(row.status).toLowerCase().replace(/[\s-]+/g, '_');
    if (CLOSED.includes(status) || row.token_settled) continue;
    const at = toInstant(row.kickoff_at) ?? kickoffInstant(row.match_date ?? row.date, row.match_time ?? row.time, row.match_timezone ?? row.timezone);
    if (at === null || at <= now) continue;
    const fixture = [text(row.home_team ?? row.homeTeam), text(row.away_team ?? row.awayTeam)].filter(Boolean).join(' vs ') || 'your match';
    const reference = text(row.reference_id ?? row.request_id ?? row._id ?? row.id) || fixture;
    const who = text(row.player_name ?? row.club_name);
    const label = who ? `${fixture} (${who})` : fixture;
    const assigned = !!(row.assigned_dco_id || row.dco_id || row.assigned_scout_id || row.assigned_dco_name) || IN_WORK.includes(status);
    if (!assigned) {
      out.push({
        id: `request-officer:${reference}:${at}`, icon: 'fa-user-clock', at,
        title: `Stats request waiting for a data officer: ${label}`,
        detail: 'If no officer is assigned before kick-off, the request is cancelled and the tokens are returned.',
        actionLabel: 'View request', onOpen: open,
      });
    } else if (at - now <= DAY) {
      out.push({
        id: `request-kickoff:${reference}:${at}`, icon: 'fa-futbol', at,
        title: `Tracked match kicks off: ${label}`,
        detail: 'A data officer is assigned. Check that the lineup and shirt numbers are correct before kick-off.',
        actionLabel: 'View request', onOpen: open,
      });
    }
  }
  return out;
}

/** Competitions and trials whose registration is still open. */
function registrationDeadlines(competitions: Row[], applied: string[], now: number, open: () => void): Deadline[] {
  const out: Deadline[] = [];
  for (const row of competitions) {
    const id = text(row._id ?? row.id);
    const at = toInstant(row.deadline ?? row.registration_deadline ?? row.registrationDeadline);
    if (!id || at === null || applied.includes(id)) continue;
    // A date without a time means "until the end of that day".
    const end = /T\d/.test(text(row.deadline ?? row.registration_deadline ?? row.registrationDeadline)) ? at : at + DAY - 1000;
    if (end <= now || end - now > 14 * DAY) continue;
    out.push({
      id: `registration:${id}:${end}`, icon: 'fa-trophy', at: end,
      title: `Registration closes: ${text(row.title ?? row.name) || 'competition'}`,
      detail: 'Register before the deadline to take part.', actionLabel: 'View competition', onOpen: open,
    });
  }
  return out;
}

/** Agreements that end soon. */
function endingSoon(rows: Row[], kind: string, nameOf: (row: Row) => string, now: number, open: () => void): Deadline[] {
  const out: Deadline[] = [];
  for (const row of rows) {
    if (!row) continue;
    const status = text(row.status).toLowerCase();
    if (status && !['active', 'accepted', 'approved', 'signed'].includes(status)) continue;
    const at = toInstant(row.end_date ?? row.endDate);
    if (at === null) continue;
    const end = at + DAY - 1000;
    if (end <= now || end - now > 14 * DAY) continue;
    out.push({
      id: `ending:${kind}:${text(row.contract_id ?? row.request_id ?? row._id ?? row.id)}:${end}`, icon: 'fa-file-signature', at: end,
      title: `${kind} ends: ${nameOf(row) || 'agreement'}`, detail: 'Renew it before it ends if you want it to continue.',
      actionLabel: 'View', onOpen: open,
    });
  }
  return out;
}

export function usePlayerDeadlines(data: Row, goTab: (tab: any, subTab?: string) => void): Deadline[] {
  const minute = useMinute();
  return useMemo(() => {
    const now = Date.now();
    return [
      ...requestDeadlines(data.statsRequests ?? [], now, () => goTab('matchcentre')),
      ...registrationDeadlines(data.competitions ?? [], (data.appliedCompetitionIds ?? []).map(String), now, () => goTab('career', 'competitions')),
      ...endingSoon([data.activeContract], 'Agent contract', (row) => text(row.agent_name ?? row.agentName ?? row.agency), now, () => goTab('career', 'contracts')),
      ...endingSoon(data.contentManagerContracts ?? [], 'Content manager agreement', (row) => text(row.manager_name ?? row.title), now, () => goTab('career', 'contracts')),
    ];
  }, [data.statsRequests, data.competitions, data.appliedCompetitionIds, data.activeContract, data.contentManagerContracts, goTab, minute]);
}
