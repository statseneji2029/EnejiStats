/**
 * Time limits on the scout dashboard, worked out from records the dashboard has already loaded.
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

/** A free trial or subscription that ends within two weeks. */
export function useScoutDeadlines(user: Row, goTab: (tab: any, view?: string) => void): Deadline[] {
  const minute = useMinute();
  return useMemo(() => {
    const now = Date.now();
    const status = text(user.subscription_status ?? user.subscriptionStatus).toLowerCase();
    const trial = status === 'trial' || (!status && !!(user.trial_end_date ?? user.trialEndDate));
    const raw = trial ? (user.trial_end_date ?? user.trialEndDate) : (user.subscription_end_date ?? user.subscriptionEndDate ?? user.subscription_expires_at);
    const at = toInstant(raw);
    if (at === null || ['cancelled', 'canceled', 'expired'].includes(status)) return [];
    const end = /T\d/.test(text(raw)) ? at : at + DAY - 1000;
    if (end <= now || end - now > 14 * DAY) return [];
    return [{
      id: `plan:${trial ? 'trial' : 'subscription'}:${end}`, icon: 'fa-credit-card', at: end,
      title: trial ? 'Your free trial ends' : 'Your subscription ends',
      detail: 'Subscribe before it ends to keep searching players and writing reports.',
      actionLabel: trial ? 'Choose a plan' : 'Renew', onOpen: () => goTab('subscription'),
    }];
  }, [user, goTab, minute]);
}
