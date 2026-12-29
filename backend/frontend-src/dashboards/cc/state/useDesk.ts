/** The support desk shared by the tabs: the agent's profile, the waiting queue and the agent's open conversations. */
import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { careApi, isAbortError } from '../api';
import { errorText } from '../lib/format';
import { useLiveRefresh } from '../lib/live';
import type { AgentProfile, Availability, Ticket, ToastFn } from '../types';

export interface Desk {
  profile: AgentProfile | null;
  queue: Ticket[] | null;
  chats: Ticket[] | null;
  error: string;
  /** Milliseconds since the desk was last read from the server. */
  syncedAt: number | null;
  reload: () => void;
  setAvailability: (status: Availability) => Promise<void>;
  availabilityBusy: boolean;
  accept: (ticket: Ticket) => Promise<Ticket | null>;
  accepting: string;
}

export const DeskContext = createContext<Desk | null>(null);
export function useDesk(): Desk {
  const value = useContext(DeskContext);
  if (!value) throw new Error('DeskContext is missing');
  return value;
}

const POLL_MS = 10000;

export function useDeskStore(uid: string, toast: ToastFn, version: number): Desk {
  const [profile, setProfile] = useState<AgentProfile | null>(null);
  const [queue, setQueue] = useState<Ticket[] | null>(null);
  const [chats, setChats] = useState<Ticket[] | null>(null);
  const [error, setError] = useState('');
  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [accepting, setAccepting] = useState('');
  const known = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!uid) return undefined;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1); }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') setTick((n) => n + 1); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [uid]);

  useEffect(() => {
    if (!uid) return undefined;
    const controller = new AbortController();
    Promise.all([careApi.me(controller.signal), careApi.queue(controller.signal), careApi.chats(controller.signal)])
      .then(([me, waiting, mine]) => {
        setProfile(me); setQueue(waiting.tickets); setChats(mine.tickets); setError(''); setSyncedAt(Date.now());
        // A ticket that joins the queue while the desk is open is announced once.
        const ids = waiting.tickets.map((ticket) => ticket.ticket_id);
        if (known.current) {
          const fresh = ids.filter((id) => !known.current!.has(id));
          if (fresh.length && me.status === 'online') toast(fresh.length === 1 ? 'A new ticket is waiting in the queue.' : `${fresh.length} new tickets are waiting in the queue.`, 'info', 6000);
        }
        known.current = new Set(ids);
      })
      .catch((failure) => { if (!isAbortError(failure)) setError(errorText(failure, 'The support desk could not be refreshed.')); });
    return () => controller.abort();
  }, [uid, tick, version, toast]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  // A new ticket or a taken one shows at once; the timed refresh above remains the fallback.
  useLiveRefresh(reload, { enabled: !!uid, minGapMs: 1000, whileEditing: true });

  const setAvailability = useCallback(async (status: Availability) => {
    if (!profile || availabilityBusy) return;
    setAvailabilityBusy(true);
    const previous = profile.status;
    setProfile({ ...profile, status });
    try { await careApi.setStatus(profile.id, status); }
    catch (failure) { setProfile((current) => (current ? { ...current, status: previous } : current)); toast(errorText(failure), 'error'); }
    finally { setAvailabilityBusy(false); }
  }, [profile, availabilityBusy, toast]);

  const accept = useCallback(async (ticket: Ticket) => {
    if (accepting) return null;
    setAccepting(ticket.ticket_id);
    try {
      const result = await careApi.accept(ticket.ticket_id);
      setQueue((current) => (current ?? []).filter((item) => item.ticket_id !== ticket.ticket_id));
      setChats((current) => [result.ticket, ...(current ?? []).filter((item) => item.ticket_id !== ticket.ticket_id)]);
      toast(`Ticket ${ticket.ticket_id} is now yours.`, 'success');
      return result.ticket;
    } catch (failure) {
      toast(errorText(failure), 'error');
      setTick((n) => n + 1);
      return null;
    } finally {
      setAccepting('');
    }
  }, [accepting, toast]);

  return useMemo(() => ({ profile, queue, chats, error, syncedAt, reload, setAvailability, availabilityBusy, accept, accepting }),
    [profile, queue, chats, error, syncedAt, reload, setAvailability, availabilityBusy, accept, accepting]);
}
