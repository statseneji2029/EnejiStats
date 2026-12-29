/**
 * Competitions — open competitions and trials with an application form
 * prefilled from the player's profile. Verified identity fields (name,
 * player ID, position, playing category) are locked; contact details and
 * the message are editable before sending.
 */
import { useState } from 'preact/hooks';
import { ApiError, playerApi } from '../../api';
import EmptyState from '../../components/EmptyState';
import ModalDrawer from '../../components/ModalDrawer';
import { fmtDate, playerCategory, playerFullName, playerPositionDisplay } from '../../lib/format';
import { useDashboard } from '../../state/usePlayerDashboard';
import type { Competition } from '../../types';

interface ApplyForm {
  full_name: string; player_id: string; position: string; category: string; club: string; nationality: string;
  phone: string; email: string; dob: string; height: string; message: string;
}

const competitionId = (competition: Competition) => String(competition._id || competition.id || '');
const competitionTitle = (competition: Competition) => String(competition.title || competition.name || 'Competition');

const LockedField = ({ id, label, value }: { id: string; label: string; value: string }) => (
  <div class="form-group">
    <label for={id}>{label} <span class="locked-hint"><i class="fas fa-lock" aria-hidden="true"></i> From profile</span></label>
    <input id={id} type="text" class="input-locked" value={value} readOnly aria-readonly="true" />
  </div>
);

export default function Competitions() {
  const { data, uid, toast, patch, reload, failed } = useDashboard();
  const { player, competitions, appliedCompetitionIds } = data;
  const [target, setTarget] = useState<Competition | null>(null);
  const [form, setForm] = useState<ApplyForm | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fullName = playerFullName(player);
  const playerId = String(player?.player_id || player?.user_id || player?._id || uid);
  const positionDisplay = playerPositionDisplay(player);

  const openApply = (competition: Competition) => {
    setTarget(competition);
    setForm({
      full_name: fullName, player_id: playerId, position: positionDisplay,
      category: playerCategory(player),
      club: player?.current_club || 'Free Agent', nationality: player?.nationality || '',
      phone: player?.phone || '', email: player?.email || '', dob: String(player?.dob || '').slice(0, 10),
      height: player?.height ? `${player.height}cm` : '', message: '',
    });
  };
  const close = () => { if (!submitting) { setTarget(null); setForm(null); } };
  const set = (key: keyof ApplyForm) => (event: Event) => {
    const value = (event.currentTarget as HTMLInputElement | HTMLTextAreaElement).value;
    setForm((current) => (current ? { ...current, [key]: value } : current));
  };

  const submit = async (event: Event) => {
    event.preventDefault();
    if (!target || !form || submitting) return;
    const id = competitionId(target);
    const title = competitionTitle(target);
    setSubmitting(true);
    try {
      const result = await playerApi.applyToCompetition(uid, id, {
        competition_id: id, competition_title: title, player_id: form.player_id, player_name: form.full_name,
        player_category: form.category, player_position: form.position, player_club: form.club || 'Free Agent',
        player_phone: form.phone, player_email: form.email, player_dob: form.dob, player_height: form.height,
        player_nationality: form.nationality, message: form.message, applied_at: new Date().toISOString(),
      });
      patch((current) => ({ appliedCompetitionIds: current.appliedCompetitionIds.includes(id) ? current.appliedCompetitionIds : [...current.appliedCompetitionIds, id] }));
      toast(result?.already_applied
        ? `You have already applied for "${title}".`
        : `Application submitted for "${title}"! Your Player ID (${playerId}) has been recorded.`, result?.already_applied ? 'info' : 'success', 6000);
      setTarget(null); setForm(null);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Your application could not be sent. Please try again.', 'error', 6000);
    } finally { setSubmitting(false); }
  };

  return (
    <div>
      <div class="card competitions-intro">
        <div class="competitions-intro__title"><i class="fas fa-trophy" aria-hidden="true"></i> Competitions &amp; Trials</div>
        <div class="competitions-intro__text">Express your interest in competitions and trials directly from your dashboard. Your Player ID ({playerId}) will be automatically attached to all applications.</div>
      </div>
      <div class="card">
        <div class="card-title"><i class="fas fa-list" aria-hidden="true"></i> Available Opportunities</div>
        {failed.includes('competitions') ? <EmptyState tone="error" title="Competitions could not be loaded" onRetry={() => { void reload(['competitions', 'applications']); }} />
          : competitions.length === 0 ? <EmptyState icon="fa-trophy" title="No competitions available at this time" hint="Check back later for new opportunities" />
          : competitions.map((c) => {
            const id = competitionId(c);
            const applied = appliedCompetitionIds.includes(id);
            return (
              <div key={id} class="competition-card">
                <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
                  <div class="competition-card-title" style="flex:1;">{competitionTitle(c)}</div>
                  <div style="flex-shrink:0;">
                    {applied
                      ? <span class="applied-badge"><i class="fas fa-check-circle" aria-hidden="true"></i> Applied</span>
                      : <button type="button" class="apply-btn" onClick={() => openApply(c)}><i class="fas fa-paper-plane" aria-hidden="true"></i> Apply</button>}
                  </div>
                </div>
                <p style="font-size:0.83rem;color:#374151;line-height:1.5;margin-bottom:0.4rem;margin-top:0.4rem;">{c.description || c.message || '—'}</p>
                <div class="competition-card-meta">
                  {c.organizer ? <span><i class="fas fa-building" aria-hidden="true"></i> {c.organizer}</span> : null}
                  {c.date ? <span><i class="fas fa-calendar" aria-hidden="true"></i> {fmtDate(c.date)}</span> : null}
                  {c.location ? <span><i class="fas fa-map-pin" aria-hidden="true"></i> {c.location}</span> : null}
                  {c.prize ? <span><i class="fas fa-gift" aria-hidden="true"></i> {c.prize}</span> : null}
                </div>
                {c.eligibility ? <div class="competition-note competition-note--blue"><i class="fas fa-check-circle" aria-hidden="true"></i> Eligibility: {c.eligibility}</div> : null}
                {c.how_to_register ? <div class="competition-note competition-note--green"><i class="fas fa-info-circle" aria-hidden="true"></i> {c.how_to_register}</div> : null}
                {applied ? <div class="competition-note competition-note--applied"><i class="fas fa-check" aria-hidden="true"></i> Your application has been recorded. Player ID {playerId} has been attached to this application.</div> : null}
              </div>
            );
          })}
      </div>

      {target && form ? (
        <ModalDrawer title={<><i class="fas fa-paper-plane" aria-hidden="true"></i> Apply — {competitionTitle(target)}</>} onClose={close} width={620} labelId="pd-apply-title">
          <form onSubmit={submit}>
            <div class="info-note"><i class="fas fa-check-circle" aria-hidden="true"></i> Your player details have been automatically filled from your profile. Key fields (marked with a lock) are read-only. Update phone, email or add a message before submitting.</div>
            <div class="form-row">
              <LockedField id="apply-name" label="Full Name" value={form.full_name} />
              <LockedField id="apply-id" label="Player ID" value={form.player_id} />
            </div>
            <div class="form-row">
              <LockedField id="apply-position" label="Position" value={form.position} />
              <LockedField id="apply-category" label="Playing Category" value={form.category} />
            </div>
            <div class="form-row">
              <div class="form-group"><label for="apply-club">Current Club</label><input id="apply-club" type="text" value={form.club} onInput={set('club')} placeholder="Current club or Free Agent" /></div>
              <div class="form-group"><label for="apply-nationality">Nationality</label><input id="apply-nationality" type="text" value={form.nationality} onInput={set('nationality')} placeholder="Nationality" /></div>
            </div>
            <div class="form-row">
              <div class="form-group"><label for="apply-phone">Phone Number</label><input id="apply-phone" type="tel" autocomplete="tel" value={form.phone} onInput={set('phone')} placeholder="+234 800 000 0000" /></div>
              <div class="form-group"><label for="apply-email">Email Address</label><input id="apply-email" type="email" autocomplete="email" value={form.email} onInput={set('email')} placeholder="your@email.com" /></div>
            </div>
            <div class="form-row">
              <div class="form-group"><label for="apply-dob">Date of Birth</label><input id="apply-dob" type="date" value={form.dob} onInput={set('dob')} /></div>
              <div class="form-group"><label for="apply-height">Height</label><input id="apply-height" type="text" value={form.height} onInput={set('height')} placeholder="e.g. 178cm" /></div>
            </div>
            <div class="form-group">
              <label for="apply-message">Additional Message <span style="font-weight:400;color:#94a3b8;">(optional)</span></label>
              <textarea id="apply-message" class="pd-textarea" rows={3} maxLength={1000} placeholder="Any additional information you'd like to share with the organiser..." value={form.message} onInput={set('message')}></textarea>
            </div>
            <div class="btn-row" style="margin-top:0.5rem;">
              <button type="submit" class="btn btn-primary" style="flex:1;" disabled={submitting}>
                {submitting ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Submitting…</> : <><i class="fas fa-paper-plane" aria-hidden="true"></i> Submit Application</>}
              </button>
              <button type="button" class="btn btn-outline" onClick={close} disabled={submitting}>Cancel</button>
            </div>
          </form>
        </ModalDrawer>
      ) : null}
    </div>
  );
}
