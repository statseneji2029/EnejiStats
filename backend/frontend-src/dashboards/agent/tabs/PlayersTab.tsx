/** My Players — the roster: search, filter, add a player, open statistics, credit tokens, propose a contract. */
import { POSITION_CODES } from '../lib/positions';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { agentApi, rosterApi } from '../api';
import EmptyState from '../components/EmptyState';
import ModalDrawer from '../components/ModalDrawer';
import PlayerCard from '../components/PlayerCard';
import PlayerDetailModal from '../components/PlayerDetailModal';
import ProposalModal from '../components/ProposalModal';
import { BusyButton, Field, Loadable, SectionHead } from '../components/ui';
import { errorText, text } from '../lib/format';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import type { AgentPlayer } from '../types';

const FILTERS: [string, string][] = [['all', 'All'], ['active', 'Under contract'], ['expiring_soon', 'Expiring soon'], ['free', 'No contract']];
const POSITIONS = ['', ...POSITION_CODES];

function AddPlayerModal({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const { uid, toast } = useDash();
  const [form, setForm] = useState({ name: '', position: '', club: '', nationality: '', dob: '', marketValue: '', contractStartDate: '', contractEndDate: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const datesWrong = !!form.contractStartDate && !!form.contractEndDate && form.contractEndDate <= form.contractStartDate;
  const valid = form.name.trim().length >= 2 && !!form.position && !datesWrong;

  const submit = async (event: Event) => {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try {
      await rosterApi.add(uid, {
        name: form.name.trim(), position: form.position, club: form.club.trim() || undefined, nationality: form.nationality.trim() || undefined,
        dob: form.dob || undefined, marketValue: form.marketValue ? Math.round(Number(form.marketValue)) : undefined,
        contractStartDate: form.contractStartDate || undefined, contractEndDate: form.contractEndDate || undefined,
      });
      toast(`${form.name.trim()} was added to your roster.`, 'success');
      onAdded();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-user-plus" aria-hidden="true"></i> Add a player</>} onClose={onClose} width={600} labelId="ag-add-player">
      <form onSubmit={submit} noValidate>
        <p class="ag-muted" style="margin-bottom:.75rem;">Record a player you already represent. Players with an EnejiStats account join your roster when they accept a proposal.</p>
        <div class="form-row">
          <Field label="Full name" value={form.name} onInput={set('name')} required maxLength={120} autoComplete="off" />
          <Field label="Position" value={form.position} onInput={set('position')} required options={POSITIONS.map((code) => ({ value: code, label: code || 'Select position' }))} />
        </div>
        <div class="form-row">
          <Field label="Current club" value={form.club} onInput={set('club')} maxLength={120} />
          <Field label="Nationality" value={form.nationality} onInput={set('nationality')} maxLength={80} />
        </div>
        <div class="form-row">
          <Field label="Date of birth" type="date" value={form.dob} onInput={set('dob')} max={new Date().toISOString().slice(0, 10)} />
          <Field label="Market value (₦)" type="number" value={form.marketValue} onInput={set('marketValue')} min={0} inputMode="numeric" />
        </div>
        <div class="form-row">
          <Field label="Contract start" type="date" value={form.contractStartDate} onInput={set('contractStartDate')} />
          <Field label="Contract end" type="date" value={form.contractEndDate} onInput={set('contractEndDate')} error={datesWrong ? 'The end date must be after the start date.' : undefined} />
        </div>
        {error ? <p class="ag-reason" role="alert">{error}</p> : null}
        <div class="btn-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <BusyButton type="submit" busy={busy} disabled={!valid} busyLabel="Adding…"><i class="fas fa-plus" aria-hidden="true"></i> Add player</BusyButton>
        </div>
      </form>
    </ModalDrawer>
  );
}

function CreditModal({ player, onClose }: { player: AgentPlayer; onClose: () => void }) {
  const { uid, toast, refresh } = useDash();
  const wallet = useLoad((signal) => agentApi.tokens(uid, signal), [uid]);
  const [amount, setAmount] = useState('1');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const balance = wallet.data ? Number(wallet.data.balance) || 0 : null;
  const tokens = Math.floor(Number(amount));
  const amountError = !Number.isFinite(tokens) || tokens < 1 ? 'Enter a whole number of at least 1.' : balance !== null && tokens > balance ? `You only have ${balance} token${balance === 1 ? '' : 's'}.` : '';

  const submit = async (event: Event) => {
    event.preventDefault();
    if (amountError || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await agentApi.creditTokens(uid, { playerId: player.id, amount: tokens, description: note.trim() || undefined });
      toast(`${tokens} token${tokens === 1 ? '' : 's'} sent to ${player.name}. Your balance is now ${result.agentBalance}.`, 'success');
      refresh();
      onClose();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-coins" aria-hidden="true"></i> Credit tokens</>} onClose={onClose} width={460} labelId="ag-credit">
      <form onSubmit={submit} noValidate>
        <p class="ag-muted" style="margin-bottom:.75rem;">Move tokens from your wallet to <strong>{player.name}</strong> so they can request match statistics. Only players with an active contract with you can receive tokens.</p>
        <div class="info-note" style="margin-bottom:.75rem;">Your balance: <strong>{balance === null ? (wallet.error ? 'unavailable' : 'loading…') : `${balance} token${balance === 1 ? '' : 's'}`}</strong></div>
        <Field label="Tokens to send" type="number" value={amount} onInput={setAmount} min={1} max={balance ?? undefined} required inputMode="numeric" error={amount ? amountError || undefined : undefined} />
        <Field label="Note to the player" value={note} onInput={setNote} maxLength={200} placeholder="Optional" />
        {error ? <p class="ag-reason" role="alert">{error}</p> : null}
        <div class="btn-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <BusyButton type="submit" busy={busy} disabled={!!amountError} busyLabel="Sending…">Send tokens</BusyButton>
        </div>
      </form>
    </ModalDrawer>
  );
}

export default function PlayersTab({ active }: { active: boolean }) {
  const { uid, version, requested, refresh, goTab } = useDash();
  const roster = useLoad((signal) => rosterApi.list(uid, signal), [uid, version], active);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [adding, setAdding] = useState(false);
  const [detail, setDetail] = useState<AgentPlayer | null>(null);
  const [credit, setCredit] = useState<AgentPlayer | null>(null);
  const [proposal, setProposal] = useState<AgentPlayer | null>(null);

  // Another tab can ask for the add form or for one player's sheet.
  useEffect(() => {
    if (!requested || requested.tab !== 'players') return;
    if (requested.view === 'add') { setAdding(true); return; }
    const match = roster.data?.players.find((player) => player.id === requested.view);
    if (match) setDetail(match);
  }, [requested, roster.data]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (roster.data?.players ?? []).filter((player) => {
      if (filter === 'free' ? !(player.contractStatus === 'none' || player.contractStatus === 'expired') : filter !== 'all' && player.contractStatus !== filter) return false;
      return !term || [player.name, player.club, player.position, player.nationality, player.id].some((value) => text(value).toLowerCase().includes(term));
    });
  }, [roster.data, search, filter]);

  return (
    <>
      <div class="card">
        <SectionHead title="My players" icon="fa-users" note="Everyone you represent, with their contract state.">
          <button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('find')}><i class="fas fa-magnifying-glass" aria-hidden="true"></i> Find players</button>
          <button type="button" class="btn btn-primary btn-sm" onClick={() => setAdding(true)}><i class="fas fa-user-plus" aria-hidden="true"></i> Add player</button>
        </SectionHead>
        <div class="ag-search">
          <input type="search" value={search} placeholder="Search by name, club, position or ID" aria-label="Search my players" onInput={(event) => setSearch(event.currentTarget.value)} />
          <div class="ag-chipset" role="group" aria-label="Contract filter">
            {FILTERS.map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
          </div>
        </div>
      </div>

      <Loadable state={roster} label="Your players">
        {(data) => (!data.players.length ? (
          <div class="card"><EmptyState icon="fa-users" title="You do not represent any player yet" hint="Add a player you already work with, or find players and send a proposal.">
            <div class="btn-row" style="justify-content:center;margin-top:.75rem;">
              <button type="button" class="btn btn-primary btn-sm" onClick={() => setAdding(true)}>Add player</button>
              <button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('find')}>Find players</button>
            </div>
          </EmptyState></div>
        ) : !visible.length ? (
          <div class="card"><EmptyState icon="fa-filter" title="No player matches this search" hint="Clear the search or choose another filter." /></div>
        ) : (
          <>
            <div class="ag-result-bar"><span>{visible.length} of {data.players.length} player{data.players.length === 1 ? '' : 's'}</span></div>
            <div class="ag-grid">
              {visible.map((player) => (
                <PlayerCard key={player.id} player={player} onOpen={() => setDetail(player)}>
                  <button type="button" class="btn btn-outline btn-sm" onClick={() => setDetail(player)}><i class="fas fa-chart-simple" aria-hidden="true"></i> Statistics</button>
                  {player.contractStatus === 'active' || player.contractStatus === 'expiring_soon'
                    ? <button type="button" class="btn btn-primary btn-sm" onClick={() => setCredit(player)}><i class="fas fa-coins" aria-hidden="true"></i> Credit tokens</button>
                    : <button type="button" class="btn btn-primary btn-sm" onClick={() => setProposal(player)}><i class="fas fa-paper-plane" aria-hidden="true"></i> Propose contract</button>}
                </PlayerCard>
              ))}
            </div>
          </>
        ))}
      </Loadable>

      {adding ? <AddPlayerModal onClose={() => setAdding(false)} onAdded={() => { setAdding(false); refresh(); }} /> : null}
      {detail ? <PlayerDetailModal player={detail} onClose={() => setDetail(null)} /> : null}
      {credit ? <CreditModal player={credit} onClose={() => setCredit(null)} /> : null}
      {proposal ? <ProposalModal player={proposal} onClose={() => setProposal(null)} onSent={() => setProposal(null)} /> : null}
    </>
  );
}
