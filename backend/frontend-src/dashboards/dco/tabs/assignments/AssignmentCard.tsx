/** One assignment: who or what to track, the match, the venue and the request behind it. */
import type { ComponentChildren } from 'preact';
import { formatDate, formatDateTime, formatTime } from '../../lib/format';
import type { Assignment } from '../../types';
import { STATUS_LABEL, STATUS_TONE, assignmentStage, assignmentTitle, canCheckIn, isTrackable, trackingWindow } from './logic';
import Countdown from '../../components/Countdown';

export interface AssignmentCardProps {
  assignment: Assignment;
  busy: boolean;
  /** Player assignments of one fixture can be mounted together (up to three). */
  selectable: boolean;
  selected: boolean;
  onSelect: () => void;
  onAccept: () => void;
  onDecline: () => void;
  onTrack: () => void;
  onLineups: () => void;
  /** True while this assignment is mounted on the tracker. */
  mounted: boolean;
  /** Confirms arrival at the venue from the phone's location. */
  onCheckIn: () => void;
  checkingIn: boolean;
}

const Field = ({ label, value, mono }: { label: string; value: ComponentChildren; mono?: boolean }) => (
  <div class="dc-field"><dt>{label}</dt><dd class={`${value ? '' : 'is-empty'} ${mono ? 'dc-mono' : ''}`.trim()}>{value || '—'}</dd></div>
);

export default function AssignmentCard({ assignment: a, busy, selectable, selected, onSelect, onAccept, onDecline, onTrack, onLineups, mounted, onCheckIn, checkingIn }: AssignmentCardProps) {
  const club = a.kind === 'club';
  const window_ = trackingWindow(a);
  const trackable = isTrackable(a);
  const scored = a.homeScore !== null && a.awayScore !== null;
  const titleId = `dc-asg-${a.id}`;
  // One countdown at a time: the step the officer is at (respond → arrive → kick-off → submit, see logic.ts).
  const stage = assignmentStage(a, mounted);
  const steps: [string, string][] = [['respond', 'Respond'], ['arrive', 'Arrive'], ['kickoff', 'Kick-off'], ['submit', 'Submit']];
  const stageIndex = stage ? steps.findIndex(([key]) => key === stage.key) : -1;
  return (
    <article class={`dc-asg dc-asg--${a.kind} dc-asg--${a.status}${selected ? ' is-selected' : ''}`} aria-labelledby={titleId}>
      <header class="dc-asg__head">
        <div class="dc-asg__tags">
          <span class={`badge ${STATUS_TONE[a.status]}`}>{STATUS_LABEL[a.status]}</span>
          <span class={`dc-kind dc-kind--${a.kind}`}><i class={`fas ${club ? 'fa-shield-halved' : 'fa-person-running'}`} aria-hidden="true"></i> {club ? 'Club match' : 'Player'}</span>
          {!club && a.heatmap !== null ? <span class={`dc-chip ${a.heatmap ? 'dc-chip--on' : ''}`}><i class="fas fa-fire" aria-hidden="true"></i> Heatmap {a.heatmap ? 'on' : 'off'}</span> : null}
          {a.approvalMode === 'supervisor_review' ? <span class="dc-chip"><i class="fas fa-user-check" aria-hidden="true"></i> Supervisor review</span> : null}
        </div>
        {a.referenceId ? <span class="dc-asg__ref">REF <strong>{a.referenceId}</strong></span> : null}
      </header>
      {stage ? (
        <div class="countdown-row dc-asg__timer">
          <Countdown key={stage.key} to={stage.at} label={stage.label} doneLabel={stage.doneLabel} title={stage.title} detail={stage.detail} />
          <ol class="dc-steps" aria-label="Where this assignment is">
            {steps.map(([key, text], index) => <li key={key} class={index < stageIndex ? 'is-done' : index === stageIndex ? 'is-now' : ''} aria-current={index === stageIndex ? 'step' : undefined}>{text}</li>)}
          </ol>
          {a.atVenue && stage.key !== 'submit' ? <span class="dc-chip dc-chip--ok"><i class="fas fa-location-dot" aria-hidden="true"></i> At the venue</span> : null}
        </div>
      ) : null}

      <div class="dc-asg__hero">
        <div>
          <div class="dc-asg__eyebrow">{club ? 'Track the whole match' : 'Track this player'}</div>
          <h3 id={titleId} class="dc-asg__title">{assignmentTitle(a)}</h3>
          <div class="dc-asg__tags">
            {!club && a.position ? <span class="dc-chip dc-chip--pos" title={a.matchPositionSource === 'lineup' ? "From the club's matchday lineup" : 'Until the club submits its lineup'}>{a.lineupRole === 'substitute' ? `SUB · ${a.position}` : a.position}</span> : null}
            {!club && a.jerseyNumber ? <span class="dc-chip">#{a.jerseyNumber}</span> : null}
            {!club && a.clubName ? <span class="dc-chip"><i class="fas fa-shield-halved" aria-hidden="true"></i> {a.clubName}</span> : null}
            {!club && a.playerLevel ? <span class="dc-chip">{a.playerLevel}</span> : null}
            {club && a.trackingType ? <span class="dc-chip"><i class="fas fa-satellite-dish" aria-hidden="true"></i> {a.trackingType}</span> : null}
            {club && a.category ? <span class="dc-chip">{a.category}</span> : null}
          </div>
        </div>
        <div class="dc-asg__fixture" aria-label="Fixture">
          <span class="dc-asg__team">{a.homeTeam || 'Home'}</span>
          <span class="dc-asg__score">{scored ? `${a.homeScore} – ${a.awayScore}` : 'vs'}</span>
          <span class="dc-asg__team">{a.awayTeam || 'Away'}</span>
        </div>
      </div>

      <div class="dc-asg__body">
        <section>
          <h4>Match</h4>
          <dl class="dc-fields">
            <Field label="Date" value={formatDate(a.matchDate)} />
            <Field label="Kickoff" value={formatTime(a.matchTime)} />
            <Field label="Competition" value={a.competition} />
            <Field label="Match type" value={a.matchType} />
            <Field label="Category" value={a.category} />
            <Field label="Match ID" value={a.matchId} mono />
          </dl>
        </section>
        <section>
          <h4>{club ? 'Club' : 'Player'}</h4>
          {club ? (
            <dl class="dc-fields">
              <Field label="Requested by club" value={a.clubName} />
              <Field label="Club ID" value={a.clubId} mono />
              <Field label="Club role" value={a.clubRole} />
              <Field label="Jersey colour" value={a.jerseyColor} />
              <Field label="Tracking" value={a.trackingType} />
              <Field label="Final score" value={scored ? `${a.homeScore} – ${a.awayScore}` : ''} />
            </dl>
          ) : (
            <dl class="dc-fields">
              <Field label="Player ID" value={a.playerId} mono />
              <Field label="Position in this match" value={a.lineupRole === 'substitute' ? 'Named as a substitute' : a.position ? `${a.position}${a.matchPositionSource === 'lineup' ? ' (from the lineup)' : ' (lineup not submitted yet)'}` : ''} />
              <Field label="Registered position" value={a.registeredPositionDisplay || a.registeredPosition} />
              <Field label="Jersey no." value={a.jerseyNumber} />
              <Field label="Level" value={a.playerLevel} />
              <Field label="Plays for" value={a.clubName} />
              <Field label="Represents" value={a.represents} />
            </dl>
          )}
        </section>
        <section>
          <h4>Venue</h4>
          <dl class="dc-fields">
            <Field label="Venue" value={a.venue} />
            <Field label="Address" value={a.venueAddress} />
            <Field label="LGA" value={a.venueLga} />
            <Field label="State" value={a.venueState} />
            <Field label="Country" value={a.venueCountry} />
            <Field label="Contact" value={a.contactPhone ? <a href={`tel:${a.contactPhone}`}>{a.contactPhone}</a> : ''} />
          </dl>
        </section>
        <section>
          <h4>Request</h4>
          <dl class="dc-fields">
            <Field label="Requested by" value={a.requestedBy} />
            <Field label="Origin" value={a.requestedByType} />
            <Field label="Assigned" value={formatDateTime(a.assignedAt)} />
            <Field label="Accepted" value={formatDateTime(a.acceptedAt)} />
            <Field label="Submitted" value={formatDateTime(a.completedAt)} />
            <Field label="Approval" value={a.approvalMode === 'supervisor_review' ? 'Supervisor review' : 'Published on submit'} />
          </dl>
        </section>
      </div>

      {a.notes || a.requestNotes ? <div class="dc-asg__note"><i class="fas fa-note-sticky" aria-hidden="true"></i> <span>{[a.notes, a.requestNotes].filter(Boolean).join(' · ')}</span></div> : null}
      {a.status === 'rejected' && a.rejectionReason ? <div class="dc-asg__note dc-asg__note--warn"><i class="fas fa-rotate-left" aria-hidden="true"></i> <span>Sent back for correction: {a.rejectionReason}</span></div> : null}
      {a.notTrackedReason ? <div class="dc-asg__note"><i class="fas fa-circle-info" aria-hidden="true"></i> <span>Not tracked: {a.notTrackedReason}</span></div> : null}

      <footer class="dc-asg__foot">
        {a.status === 'assigned' ? (
          <>
            <button type="button" class="btn btn-primary btn-sm" disabled={busy} onClick={onAccept}><i class={`fas ${busy ? 'fa-spinner fa-spin' : 'fa-check'}`} aria-hidden="true"></i> Accept</button>
            <button type="button" class="btn btn-danger btn-sm" disabled={busy} onClick={onDecline}><i class="fas fa-xmark" aria-hidden="true"></i> Decline</button>
          </>
        ) : null}
        {trackable ? (
          <>
            {selectable ? (
              <label class="dc-asg__pick"><input type="checkbox" checked={selected} onChange={onSelect} disabled={!window_.open} /> <span>Mount with other players</span></label>
            ) : null}
            <button type="button" class="btn btn-primary btn-sm" disabled={!window_.open} onClick={onTrack}><i class="fas fa-play" aria-hidden="true"></i> {club ? 'Open match tracker' : a.status === 'rejected' ? 'Track again' : 'Track player'}</button>
            {a.matchId ? <button type="button" class="btn btn-outline btn-sm" onClick={onLineups}><i class="fas fa-people-group" aria-hidden="true"></i> Matchday lineups</button> : null}
            {canCheckIn(a) ? <button type="button" class="btn btn-outline btn-sm" disabled={checkingIn} onClick={onCheckIn}><i class={`fas ${checkingIn ? 'fa-spinner fa-spin' : 'fa-location-crosshairs'}`} aria-hidden="true"></i> Check in at venue</button> : null}
            {!window_.open ? <span class="dc-asg__hint"><i class="fas fa-clock" aria-hidden="true"></i> {window_.message}</span> : null}
          </>
        ) : null}
        {a.status === 'pending_approval' ? <span class="dc-asg__hint"><i class="fas fa-hourglass-half" aria-hidden="true"></i> Submitted — waiting for the supervisor's approval.</span> : null}
        {a.status === 'completed' ? <span class="dc-asg__hint dc-asg__hint--ok"><i class="fas fa-circle-check" aria-hidden="true"></i> Completed{a.completedAt ? ` on ${formatDate(a.completedAt)}` : ''}.</span> : null}
        {a.status === 'expired' ? <span class="dc-asg__hint"><i class="fas fa-calendar-xmark" aria-hidden="true"></i> {a.rawStatus === 'assigned' || a.rawStatus === 'pending' ? 'This assignment was not answered in time (2 hours before kick-off) and can no longer be accepted.' : 'The match day has passed without a submission.'}</span> : null}
        {a.matchId && (a.status === 'completed' || a.status === 'pending_approval') && club ? <a class="btn btn-outline btn-sm" href={`/matches/${encodeURIComponent(a.matchId)}`} target="_blank" rel="noopener"><i class="fas fa-file-lines" aria-hidden="true"></i> Match report</a> : null}
      </footer>
    </article>
  );
}
