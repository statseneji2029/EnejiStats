/** Competitions — publish events, follow their places and confirm teams that booked a place. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { competitionApi } from '../api';
import CompetitionForm from '../components/CompetitionForm';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import ModalDrawer from '../components/ModalDrawer';
import { Loadable, SectionHead, Tag, type Tone } from '../components/ui';
import { errorText, formatDate, formatDateTime, naira, text, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import type { Competition, Dict } from '../types';
import Countdown from '../components/Countdown';

/** A deadline stored as a date runs until the end of that day. */
const registrationEnd = (value: string): number => { const at = new Date(value).getTime(); return /T\d/.test(value) ? at : at + 86399000; };

const TONE: Record<string, Tone> = { draft: 'grey', published: 'blue', ongoing: 'live', completed: 'green', cancelled: 'red' };
const REG_TONE: Record<string, Tone> = { registered: 'green', reserved: 'amber', payment_pending: 'violet', email_verification_pending: 'grey', cancelled: 'red', rejected: 'red', expired: 'grey' };
const place = (c: Competition) => [c.venue, c.city, c.lga, c.state, c.country].map(text).filter((part, index, all) => part && all.indexOf(part) === index).join(', ');

function Registrations({ competition, onClose, onChanged }: { competition: Competition; onClose: () => void; onChanged: () => void }) {
  const { toast } = useDash();
  const [reload, setReload] = useState(0);
  const list = useLoad((signal) => competitionApi.registrations(competition.id, signal), [competition.id, reload]);
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState<Dict | null>(null);

  const register = async () => {
    if (!confirm) return;
    const id = String(confirm.id);
    setBusy(id);
    try {
      await competitionApi.register(competition.id, id);
      toast(`${confirm.team_name || 'The team'} is now registered. A confirmation email was sent.`, 'success');
      setConfirm(null);
      setReload((n) => n + 1);
      onChanged();
    } catch (failure) {
      toast(errorText(failure), 'error');
    } finally {
      setBusy('');
    }
  };
  const exportCsv = (rows: Dict[]) => {
    const head = ['Team', 'Contact', 'Phone', 'Email', 'State', 'City', 'Status', 'Booked'];
    const cell = (value: unknown) => `"${text(value).replace(/"/g, '""')}"`;
    const lines = rows.map((row) => [row.team_name, row.contact_name, row.contact_phone, row.contact_email, row.state, row.city, row.status, row.created_at].map(cell).join(','));
    const blob = new Blob([`\ufeff${head.join(',')}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${competition.name.replace(/[^\w-]+/g, '_')}_registrations.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  };

  return (
    <ModalDrawer title={<><i class="fas fa-users" aria-hidden="true"></i> Registrations — {competition.name}</>} onClose={onClose} width={860} labelId="co-regs">
      <Loadable state={list} label="Registrations">
        {(data) => (data.registrations.length ? (
          <>
            <div class="co-result-bar">
              <span>{data.total} team{data.total === 1 ? '' : 's'} · {data.registrations.filter((row) => row.status === 'registered').length} registered</span>
              <button type="button" class="btn btn-outline btn-sm" onClick={() => exportCsv(data.registrations)}><i class="fas fa-file-csv" aria-hidden="true"></i> Download CSV</button>
            </div>
            <div class="table-scroll" tabIndex={0} role="region" aria-label="Registrations">
              <table class="co-table">
                <thead><tr><th scope="col">Team</th><th scope="col">Contact</th><th scope="col">Location</th><th scope="col">Booked</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead>
                <tbody>
                  {data.registrations.map((row) => {
                    const status = text(row.status).toLowerCase();
                    return (
                      <tr key={row.id}>
                        <td><strong>{text(row.team_name) || '—'}</strong>{row.booking_code ? <div class="co-muted co-mono">{row.booking_code}</div> : null}</td>
                        <td>{text(row.contact_name)}<div class="co-muted">{[text(row.contact_phone), text(row.contact_email)].filter(Boolean).join(' · ')}</div></td>
                        <td>{[row.city, row.lga, row.state].map(text).filter(Boolean).join(', ') || '—'}</td>
                        <td>{formatDateTime(row.created_at) || '—'}</td>
                        <td><Tag tone={REG_TONE[status] ?? 'grey'}>{titleCase(status) || 'Unknown'}</Tag>{row.payment_status ? <div class="co-muted">Payment: {titleCase(row.payment_status)}</div> : null}</td>
                        <td>{status === 'reserved' || status === 'payment_pending'
                          ? <button type="button" class="btn btn-primary btn-sm" disabled={busy === String(row.id)} onClick={() => setConfirm(row)}>Confirm place</button>
                          : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : <EmptyState icon="fa-users-slash" title="No team has registered yet" hint="Bookings appear here as soon as a team reserves a place on the competitions page." />)}
      </Loadable>
      {confirm ? (
        <ConfirmDialog title="Confirm this team's place?" icon="fa-circle-check" busy={!!busy} confirmLabel="Confirm registration"
          message={`${confirm.team_name || 'This team'} will be marked as registered${competition.registration_fee ? ` and its payment of ${naira(competition.registration_fee)} as received` : ''}. One place is taken and the contact is emailed.`}
          onConfirm={register} onCancel={() => setConfirm(null)} />
      ) : null}
    </ModalDrawer>
  );
}

export default function CompetitionsTab({ active }: { active: boolean }) {
  const { version, refresh, requested } = useDash();
  const list = useLoad((signal) => competitionApi.list(signal), [version], active);
  const [editing, setEditing] = useState<Competition | 'new' | null>(null);
  const [regs, setRegs] = useState<Competition | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => { if (requested?.tab === 'competitions' && requested.view === 'new') setEditing('new'); }, [requested]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (list.data?.competitions ?? []).filter((item) => (!status || text(item.status).toLowerCase() === status)
      && (!term || [item.name, item.category, item.state, item.city, item.venue].some((value) => text(value).toLowerCase().includes(term))));
  }, [list.data, search, status]);


  return (
    <>
      <div class="card">
        <SectionHead title="Competitions" icon="fa-trophy" note="Published competitions appear on the public Competitions page and accept team registrations.">
          <button type="button" class="btn btn-primary btn-sm" onClick={() => setEditing('new')}><i class="fas fa-plus" aria-hidden="true"></i> New competition</button>
        </SectionHead>
        <div class="co-search">
          <input type="search" value={search} placeholder="Search by name, type or place" aria-label="Search competitions" onInput={(event) => setSearch(event.currentTarget.value)} />
          <select value={status} aria-label="Filter by status" onChange={(event) => setStatus(event.currentTarget.value)}>
            <option value="">All statuses</option>
            {Object.keys(TONE).map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
          </select>
        </div>
      </div>
      <Loadable state={list} label="Competitions">
        {(data) => (!data.competitions.length ? (
          <div class="card"><EmptyState icon="fa-trophy" title="No competitions yet" hint="Create the first competition to open registrations.">
            <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={() => setEditing('new')}>New competition</button>
          </EmptyState></div>
        ) : !rows.length ? (
          <div class="card"><EmptyState icon="fa-filter" title="No competition matches this search" /></div>
        ) : (
          <div class="co-grid">
            {rows.map((item) => {
              const max = Number(item.maxTeams || item.participants) || 0;
              const taken = Number(item.registeredTeams) || 0;
              const held = Number(item.bookedTeams) || 0;
              const tone = TONE[text(item.status).toLowerCase()] ?? 'grey';
              return (
                <article key={item.id} class="card co-comp">
                  <div class="co-chips"><Tag tone={tone}>{titleCase(item.status) || 'Draft'}</Tag>{item.category ? <span class="co-chip">{item.category}</span> : null}{item.ageGroup ? <span class="co-chip">{item.ageGroup}</span> : null}</div>
                  <h3>{item.name}</h3>
                  <div class="co-comp__meta">
                    {item.canonicalId ? <span title="Catalogue ID: the same competition cannot be registered twice"><i class="fas fa-fingerprint" aria-hidden="true"></i> {item.canonicalId}</span> : null}
                    <span><i class="fas fa-calendar" aria-hidden="true"></i> {item.startDate ? `${formatDate(item.startDate)}${item.endDate && item.endDate !== item.startDate ? ` – ${formatDate(item.endDate)}` : ''}` : 'Dates not set'}</span>
                    {item.deadline ? <span><i class="fas fa-hourglass-end" aria-hidden="true"></i> Register by {formatDate(item.deadline)}</span> : null}
                    {item.deadline && registrationEnd(item.deadline) > Date.now() ? <Countdown compact to={registrationEnd(item.deadline)} label="Registration closes in" doneLabel="Registration closed" title="Competition registration" detail="Clubs can register for this competition until the deadline. Registration closes by itself when the time runs out." /> : null}
                    {place(item) ? <span><i class="fas fa-location-dot" aria-hidden="true"></i> {place(item)}</span> : null}
                    <span><i class="fas fa-money-bill-wave" aria-hidden="true"></i> {Number(item.registration_fee) ? naira(item.registration_fee) : 'Free entry'}</span>
                  </div>
                  <div class="co-slots">
                    <div class="co-slots__bar" role="progressbar" aria-valuemin={0} aria-valuemax={max || taken || 1} aria-valuenow={taken} aria-label="Places taken">
                      <div class="co-slots__fill" style={`width:${max ? Math.min(100, Math.round((taken / max) * 100)) : taken ? 100 : 0}%;`}></div>
                    </div>
                    <div class="co-slots__text"><span>{taken} registered{held ? ` · ${held} on hold` : ''}</span><span>{max ? `${Math.max(0, max - taken)} of ${max} places left` : 'No limit'}</span></div>
                  </div>
                  <div class="co-pcard__foot">
                    <button type="button" class="btn btn-outline btn-sm" onClick={() => setRegs(item)}><i class="fas fa-users" aria-hidden="true"></i> Teams</button>
                    <button type="button" class="btn btn-primary btn-sm" onClick={() => setEditing(item)}><i class="fas fa-pen" aria-hidden="true"></i> Edit</button>
                  </div>
                </article>
              );
            })}
          </div>
        ))}
      </Loadable>
      {editing ? <CompetitionForm competition={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} /> : null}
      {regs ? <Registrations competition={regs} onClose={() => setRegs(null)} onChanged={refresh} /> : null}
    </>
  );
}
