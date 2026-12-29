// @ts-nocheck — ported from the original EnejiStats club Match Centre; logic preserved line for line.
/** Competitions — open competitions and tournaments a club can apply to. */
import { useState, useEffect, useMemo } from 'preact/hooks';
import { apiCall } from '../../api';
import {
  dedupeBy, fmtDate, idOf, isPast, jsonBody,
} from './logic';
import {
  EmptyState,
} from './ui';

/* ═══════════════════════════════════════════════════════════
   OPERATIONS: COMPETITIONS
═══════════════════════════════════════════════════════════ */
export function CompetitionsTab({ ctx, competitions: rawCompetitions }) {
  const competitions = useMemo(() => dedupeBy((rawCompetitions || []).filter((c) => { const dl = c.deadline || c.registration_deadline; return !dl || !isPast({ date: dl, time: '23:59' }); }), (c) => idOf(c)), [rawCompetitions]);
  const [applications, setApplications] = useState(() => Object.fromEntries((rawCompetitions || []).filter((c) => c.applied || c.has_applied || c.already_applied).map((c) => [idOf(c), 'applied'])));

  // When the dashboard refreshes the list, keep local state but pick up newly applied competitions
  useEffect(() => {
    const applied = Object.fromEntries((rawCompetitions || []).filter((c) => c.applied || c.has_applied || c.already_applied).map((c) => [idOf(c), 'applied']));
    setApplications((a) => ({ ...applied, ...a }));
  }, [rawCompetitions]);

  const apply = async (comp) => {
    const id = idOf(comp);
    const title = comp.title || comp.name;
    if (applications[id]) return;
    setApplications((a) => ({ ...a, [id]: 'applying' }));
    try {
      await apiCall(`/club/${ctx.clubId}/competitions/${id}/apply`, jsonBody('POST', {
        competition_id: id, club_id: ctx.clubId, club_name: ctx.club?.club_name || ctx.club?.name,
      }));
      setApplications((a) => ({ ...a, [id]: 'applied' }));
      ctx.toast(`Applied for "${title}"!`, 'success');
    } catch (err) {
      setApplications((a) => { const next = { ...a }; delete next[id]; return next; });
      ctx.toast(err?.message || `Could not apply for "${title}"`, 'error');
    }
  };

  return (<div>
      <div class="card banner">
        <div class="banner-title"><i class="fas fa-trophy"></i> Competitions & Tournaments</div>
        <div class="banner-text">Express your club's interest in competitions. Club ID ({ctx.clubId || '—'}) will be automatically attached to all applications.</div>
      </div>
      <div class="card">
        <div class="card-title"><span><i class="fas fa-list"></i> Available Competitions</span></div>
        {competitions.length === 0
          ? (<EmptyState icon="fa-trophy" text="No competitions available at this time" />)
          : competitions.map((c, i) => {
              const id = idOf(c) || i;
              const state = applications[id];
              return (<div key={id} class="item-card">
                  <div class="row-between" style="align-items:flex-start;">
                    <div class="item-title" style="color:var(--primary);font-size:0.92rem;">{c.title || c.name}</div>
                    {state === 'applied'
                      ? (<span class="applied-badge"><i class="fas fa-check-circle"></i> Applied</span>)
                      : (<button type="button" class="btn btn-primary btn-sm" disabled={state === 'applying'} onClick={() => apply(c)}>
                          {state === 'applying' ? (<><i class="fas fa-spinner fa-spin"></i> Applying...</>) : (<><i class="fas fa-paper-plane"></i> Apply</>)}
                        </button>)}
                  </div>
                  <p style="font-size:0.83rem;color:#374151;line-height:1.5;margin:0.4rem 0;">{c.description || '—'}</p>
                  <div class="item-meta">
                    {c.organizer ? (<span><i class="fas fa-building"></i> {c.organizer}</span>) : null}
                    {c.date ? (<span><i class="fas fa-calendar"></i> {fmtDate(c.date)}</span>) : null}
                    {c.location ? (<span><i class="fas fa-map-pin"></i> {c.location}</span>) : null}
                  </div>
                  {c.eligibility ? (<div class="note" style="background:#f0f9ff;border-color:#bae6fd;color:#0369a1;"><i class="fas fa-check-circle"></i> Eligibility: {c.eligibility}</div>) : null}
                  {state === 'applied' ? (<div class="note note-green"><i class="fas fa-check"></i> Application submitted. Club ID {ctx.clubId} attached.</div>) : null}
                </div>);
            })}
      </div>
    </div>);
}
