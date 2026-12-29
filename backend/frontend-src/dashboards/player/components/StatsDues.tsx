/**
 * StatsDues — statistics a supervisor had tracked for this player, locked until the tokens are paid.
 * A pop-up explains what is needed; a banner stays on the page until the debt is cleared.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { ApiError, playerApi } from '../api';
import { fmtDate } from '../lib/format';
import { useDashboard } from '../state/usePlayerDashboard';
import type { StatsDue } from '../types';
import ModalDrawer from './ModalDrawer';

const SEEN_KEY = 'enejistats_stats_dues_seen';
const tokens = (n: number) => `${n} token${n === 1 ? '' : 's'}`;
const mark = (due: StatsDue) => `${due.reference_id}:${due.status}`;
const readSeen = (): string[] => { try { return JSON.parse(sessionStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; } };

export default function StatsDues() {
  const { data, uid, toast, reload, openWizard, goTab } = useDashboard();
  const { dues, available, auto_charge: auto } = data.statsDues;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const announced = useRef<Set<string> | null>(null);

  // The pop-up opens by itself once per visit for each stage (tracked, then ready to pay).
  const key = dues.map(mark).join('|');
  useEffect(() => { if (key && dues.some((due) => !readSeen().includes(mark(due)))) setOpen(true); }, [key]);
  const close = () => {
    try { sessionStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...readSeen(), ...dues.map(mark)])])); } catch { /* the pop-up simply shows again */ }
    setOpen(false);
  };

  // Payment can also happen on the server, for example as soon as a top-up is approved.
  useEffect(() => {
    const unlocked = data.notifications.filter((n) => n.type === 'stats_unlocked').map((n) => String(n._id || n.id));
    const known = announced.current;
    announced.current = new Set(unlocked);
    if (!known || !unlocked.some((id) => !known.has(id))) return;
    toast('Your match stats are unlocked. Open My Stats to see them.', 'success', 7000);
    window.dispatchEvent(new CustomEvent('eneji:stats-unlocked'));
    void reload(['stats', 'matches', 'tokens', 'transactions', 'statsDues']);
  }, [data.notifications]);

  if (!dues.length) return null;
  const due = dues.find((item) => item.status === 'owed') ?? dues[0];
  const owed = due.status === 'owed';
  const fixture = `${due.home_team} vs ${due.away_team}`;

  const pay = async () => {
    setBusy(true);
    try {
      const result = await playerApi.payStatsDue(uid, due.reference_id);
      toast(`${tokens(result.tokens)} deducted. Your stats are unlocked.`, 'success', 6000);
      setOpen(false);
      window.dispatchEvent(new CustomEvent('eneji:stats-unlocked'));
      goTab('stats');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'The payment did not go through. Please try again.', 'error', 7000);
    } finally {
      setBusy(false);
      void reload(['statsDues', 'tokens', 'transactions', 'notifications', 'stats', 'matches']);
    }
  };

  return (
    <div class="pd-core">
      <div class="dues-banner" role="status">
        <i class="fas fa-lock" aria-hidden="true"></i>
        <span><strong>Match stats locked.</strong> {fixture} needs {tokens(due.tokens)}.</span>
        <button type="button" class="btn btn-primary btn-sm" onClick={() => setOpen(true)}>View details</button>
      </div>
      {open ? (
        <ModalDrawer title={<><i class="fas fa-lock" aria-hidden="true"></i> Your match stats are locked</>} onClose={close} width={500} labelId="pd-dues-title" dismissOnBackdrop={!busy}>
          <p class="confirm-dialog__message">
            Your supervisor{due.supervisor_name ? `, ${due.supervisor_name},` : ''} had you tracked in <strong>{fixture}</strong>{due.match_date ? ` on ${fmtDate(due.match_date)}` : ''}.
            {owed ? ' The stats are approved. They appear on your dashboard after the tokens are paid.' : ' The supervisor is checking the stats now. They need tokens before they can appear on your dashboard.'}
          </p>
          <dl class="kv-grid dues-facts">
            <dt class="kv-k">Tokens needed</dt><dd class="kv-v"><strong>{due.tokens}</strong> ({due.level} level{due.heatmap ? ', with heatmap' : ''})</dd>
            <dt class="kv-k">You have</dt><dd class="kv-v">{tokens(available)}</dd>
            {due.short_by > 0 ? <><dt class="kv-k">Still needed</dt><dd class="kv-v dues-short">{tokens(due.short_by)}</dd></> : null}
          </dl>
          <p class="warning-note">
            {due.short_by > 0
              ? `Top up ${tokens(due.short_by)}. ${auto ? 'The payment is then taken automatically and your stats unlock.' : 'Then return here to pay.'}`
              : owed ? 'You have enough tokens.' : auto ? 'You have enough tokens. They are taken when the supervisor approves the stats.' : 'You have enough tokens. You can pay once the supervisor approves the stats.'}
            {' '}Supervisors cannot give you other stats until this is cleared.
          </p>
          <div class="btn-row">
            <button type="button" class="btn btn-outline" onClick={close} disabled={busy}>Later</button>
            {due.short_by > 0
              ? <button type="button" class="btn btn-primary" onClick={() => { close(); openWizard('TOKEN_PURCHASE'); }}><i class="fas fa-plus" aria-hidden="true"></i> Top up tokens</button>
              : owed ? <button type="button" class="btn btn-primary" disabled={busy} onClick={() => { void pay(); }}>{busy ? 'Paying…' : `Pay ${tokens(due.tokens)} and unlock`}</button> : null}
          </div>
        </ModalDrawer>
      ) : null}
    </div>
  );
}
