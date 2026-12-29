/** ClubAgreements — agreements with registered clubs. An active one lets the manager request that club's statistics. */
import { useCallback, useEffect, useState } from 'preact/hooks';
import { ApiError, cmApi } from '../api';
import Avatar from '../components/Avatar';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import ModalDrawer from '../components/ModalDrawer';
import { fmtDate, statusTone, todayIso } from '../lib/format';
import { useDashboard } from '../state/useContentManager';
import type { ClubContract, ClubOption } from '../types';

const message = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);
const nextYear = (iso: string) => {
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  date.setFullYear(date.getFullYear() + 1);
  return date.toISOString().slice(0, 10);
};

function ProposeDialog({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const { toast } = useDashboard();
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<ClubOption[] | null>(null);
  const [error, setError] = useState('');
  const [club, setClub] = useState<ClubOption | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(() => ({
    title: 'Club Content Management Agreement', start_date: todayIso(), end_date: nextYear(todayIso()),
    responsibilities: 'Requesting match statistics for the club and its players, and publishing verified performance content.', message: '',
  }));
  const set = (key: keyof typeof form) => (event: Event) => setForm((f) => ({ ...f, [key]: (event.currentTarget as HTMLInputElement).value }));

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      cmApi.searchClubs(search, controller.signal).then((r) => { setOptions(r.clubs); setError(''); })
        .catch((e) => { if (!controller.signal.aborted) setError(message(e, 'Clubs could not be loaded.')); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [search]);

  const submit = async (event: Event) => {
    event.preventDefault();
    if (!club || busy) return;
    setBusy(true);
    try {
      await cmApi.createClubContract({ club_id: club.club_id, ...form });
      toast(`Agreement sent to ${club.club_name}. You can request its stats once the club accepts.`, 'success', 6000);
      onSent();
    } catch (e) { toast(message(e, 'The agreement could not be sent.'), 'error'); } finally { setBusy(false); }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-shield-halved" aria-hidden="true"></i> New club agreement</>} onClose={() => { if (!busy) onClose(); }} width={600} labelId="cm-club-agreement" dismissOnBackdrop={false}>
      {!club ? (
        <>
          <div class="fg"><label class="fl" for="cm-club-search">Registered club</label><input id="cm-club-search" class="fc" type="search" placeholder="Search by club name" value={search} onInput={(e) => setSearch(e.currentTarget.value)} /></div>
          {error ? <EmptyState tone="error" title={error} /> : options === null ? <EnejiLoader variant="inline" label="Loading clubs…" /> : options.length === 0 ? <EmptyState icon="fa-shield-halved" title="No registered club matches" /> : (
            <div class="cm-club-options">
              {options.map((o) => (
                <button key={o.club_id} type="button" disabled={o.agreement !== 'none'} onClick={() => setClub(o)}>
                  <Avatar name={o.club_name} src={o.logo_url} size={36} />
                  <span><strong>{o.club_name}</strong><small>{[o.category, o.state, o.country].filter(Boolean).join(' · ')}</small></span>
                  <em>{{ none: 'Select', pending: 'Waiting for the club', active: 'Agreement active', taken: 'Has a content manager' }[o.agreement]}</em>
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <form onSubmit={submit}>
          <div class="cm-person"><Avatar name={club.club_name} src={club.logo_url} size={48} /><div><div class="cm-person__name">{club.club_name}</div><button type="button" class="btn btn-outline btn-sm" onClick={() => setClub(null)}>Change club</button></div></div>
          <div class="mc-grid">
            <div class="mc-span-3 fg"><label class="fl" for="cm-ca-title">Agreement title *</label><input id="cm-ca-title" class="fc" required maxLength={120} value={form.title} onInput={set('title')} /></div>
            <div class="fg"><label class="fl" for="cm-ca-start">Start date *</label><input id="cm-ca-start" class="fc" type="date" required min={todayIso()} value={form.start_date} onInput={set('start_date')} /></div>
            <div class="fg"><label class="fl" for="cm-ca-end">End date *</label><input id="cm-ca-end" class="fc" type="date" required min={form.start_date} max={nextYear(form.start_date)} value={form.end_date} onInput={set('end_date')} /></div>
            <div class="mc-span-3 fg"><label class="fl" for="cm-ca-resp">What you will manage</label><textarea id="cm-ca-resp" class="fc" rows={2} maxLength={600} value={form.responsibilities} onInput={set('responsibilities')}></textarea></div>
            <div class="mc-span-3 fg"><label class="fl" for="cm-ca-msg">Message to the club (optional)</label><textarea id="cm-ca-msg" class="fc" rows={2} maxLength={800} value={form.message} onInput={set('message')}></textarea></div>
          </div>
          <div class="note note-blue"><i class="fas fa-wallet" aria-hidden="true"></i> After the club accepts, your requests for the club and its players are paid from the club's tokens.</div>
          <div class="btn-row" style="justify-content:flex-end;margin-top:1rem;">
            <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" class="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send for club approval'}</button>
          </div>
        </form>
      )}
    </ModalDrawer>
  );
}

export default function ClubAgreements() {
  const { data, toast, reload, goTab } = useDashboard();
  const [rows, setRows] = useState<ClubContract[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [proposing, setProposing] = useState(false);
  const [ending, setEnding] = useState<ClubContract | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => cmApi.clubContracts().then((r) => { setRows(r.contracts); setFailed(false); }).catch(() => setFailed(true)), []);
  // A club's answer arrives as a notification, so the list follows it.
  useEffect(() => { void load(); }, [load, data.notifications.length]);

  const end = async (reason: string) => {
    if (!ending) return;
    setBusy(true);
    try {
      await cmApi.terminateClubContract(ending.contract_id, reason);
      toast('Agreement closed. The club has been notified.', 'success');
      setEnding(null);
    } catch (error) { toast(message(error, 'The agreement could not be closed.'), 'error'); }
    finally { setBusy(false); void load(); void reload(['clubs']); }
  };

  return (
    <section class="card" aria-labelledby="cm-club-agreements-title">
      {proposing ? <ProposeDialog onClose={() => setProposing(false)} onSent={() => { setProposing(false); void load(); }} /> : null}
      {ending ? <ConfirmDialog title={ending.status === 'Pending' ? 'Withdraw this request?' : 'End this agreement?'} icon="fa-link-slash" danger busy={busy} confirmLabel={ending.status === 'Pending' ? 'Withdraw' : 'End agreement'}
        message={`You will not be able to request statistics for ${ending.club_name}. Requests already submitted are not affected.`} reasonLabel="Reason"
        onConfirm={(reason) => { void end(reason); }} onCancel={() => { if (!busy) setEnding(null); }} /> : null}
      <div class="card-title">
        <span id="cm-club-agreements-title"><i class="fas fa-shield-halved" aria-hidden="true"></i> Club Agreements</span>
        <button type="button" class="btn btn-primary btn-sm" onClick={() => setProposing(true)}><i class="fas fa-plus" aria-hidden="true"></i> New club agreement</button>
      </div>
      <div class="mc-sub">You can request statistics for every registered club with an active agreement. The club accepts with a verification code, and its own tokens pay.</div>
      {rows === null ? (failed ? <EmptyState tone="error" title="Club agreements could not be loaded" onRetry={() => { void load(); }} /> : <EnejiLoader variant="inline" label="Loading club agreements…" />)
        : rows.length === 0 ? <EmptyState icon="fa-shield-halved" title="No club agreements yet" hint="Send a registered club an agreement to start requesting its statistics." />
        : (
          <div class="cm-agreement-grid">
            {rows.map((row) => {
              const state = row.status === 'Active' ? 'active' : row.status === 'Pending' ? 'pending' : 'closed';
              return (
                <article key={row.contract_id} class={`cm-agreement cm-agreement--${state}`} aria-label={`Agreement with ${row.club_name}`}>
                  <header class="cm-agreement__head">
                    <Avatar name={row.club_name} src={row.club_logo} size={48} />
                    <div><div class="cm-agreement__name">{row.club_name}</div><div class="cm-agreement__meta">{row.contract_id}</div></div>
                    <span class={`badge badge-${statusTone(row.status)}`}>{row.starts_later ? `Starts ${fmtDate(row.start_date)}` : row.status}</span>
                  </header>
                  <p class="cm-agreement__text">{fmtDate(row.start_date)} to {fmtDate(row.end_date)}</p>
                  {row.termination_reason ? <p class="cm-agreement__text"><strong>Reason:</strong> {row.termination_reason}</p> : null}
                  {state === 'pending' ? <div class="note note-amber"><i class="fas fa-hourglass-half" aria-hidden="true"></i> Waiting for the club to accept.</div> : null}
                  {state !== 'closed' ? (
                    <footer class="cm-agreement__actions">
                      {state === 'active' && !row.starts_later ? <button type="button" class="btn btn-primary btn-sm" onClick={() => { void reload(['clubs']); goTab('matchcentre', 'club'); }}>Request stats</button> : null}
                      <button type="button" class="btn btn-outline btn-sm danger" onClick={() => setEnding(row)}>{state === 'pending' ? 'Withdraw' : 'End agreement'}</button>
                    </footer>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
    </section>
  );
}
