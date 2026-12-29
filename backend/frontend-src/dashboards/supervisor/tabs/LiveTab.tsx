/**
 * Live Monitoring — the control room. One card per officer and fixture, built only from
 * recorded facts: the officer's heartbeat, their phone's location against the registered
 * venue, the tracker's published clock and events, and the clubs' submitted lineups.
 */
import { useEffect, useState } from 'preact/hooks';
import { operationsApi } from '../api';
import Countdown from '../components/Countdown';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { Avatar, Contacts, PresenceLabel, SectionHead, Stale, StatusChip, Tag } from '../components/Shared';
import SubTabs from '../components/SubTabs';
import { clock, distance, formatDate, formatDateTime, formatTime, place, plural, parse, timeAgo } from '../lib/format';
import { useLoad } from '../state/useLoad';
import { useNow, useSupervisor } from '../state/useSupervisor';
import type { CheckState, ControlCard } from '../types';

type Filter = 'all' | 'attention' | 'live' | 'upcoming';
const CHECK_ICON: Record<CheckState, string> = { pass: 'fa-circle-check', warn: 'fa-triangle-exclamation', fail: 'fa-circle-xmark', na: 'fa-circle-minus' };
const CHECK_WORD: Record<CheckState, string> = { pass: 'OK', warn: 'Check', fail: 'Problem', na: 'Not due' };

const MINUTE = 60_000, HOUR = 3_600_000;
interface NextStep { at: number; label: string; doneLabel: string; title: string; detail: string; }
/**
 * What the officer has to do next on this match and by when — the same four steps the officer sees
 * on their own assignment card (answer, arrive, kick-off, submit), one at a time.
 */
function nextStep(card: ControlCard, now: number): NextStep | null {
  const kickoff = parse(card.match.kickoff)?.getTime();
  if (!kickoff) return null;
  const who = card.officer.name || 'The officer';
  if (card.status === 'assigned') {
    const answerBy = parse(card.respond_by)?.getTime() ?? kickoff - 2 * HOUR;
    return { at: answerBy, label: 'Answer due in', doneLabel: 'Not answered in time', title: `${who} has not answered yet`,
      detail: 'Assignments must be accepted or declined at least 2 hours before kick-off. If this runs out, withdraw the assignment and give it to another officer.' };
  }
  if (card.status !== 'accepted' && card.status !== 'in_progress' && card.status !== 'returned') return null;
  const started = card.live?.status === 'live' || card.live?.status === 'half_time';
  if (!started && now < kickoff - 30 * MINUTE && card.gps.state !== 'on_site') {
    return { at: kickoff - 30 * MINUTE, label: 'Due at the venue in', doneLabel: 'Should be at the venue', title: `${who} should be at the venue`,
      detail: 'Officers are expected at the ground with location on 30 minutes before kick-off, when tracking opens. Their arrival shows here once their phone reports from inside the venue area.' };
  }
  if (!started && now < kickoff) {
    return { at: kickoff, label: 'Kick-off in', doneLabel: 'Kick-off time', title: 'Waiting for kick-off',
      detail: `${card.gps.state === 'on_site' ? `${who} is at the venue. ` : ''}The tracker's match clock unlocks at the scheduled kick-off and cannot be started earlier.` };
  }
  if (now < kickoff + 5 * HOUR) {
    return { at: kickoff + 5 * HOUR, label: card.status === 'returned' ? 'Corrections due in' : 'Stats due in', doneLabel: 'Tracking window closed', title: card.status === 'returned' ? 'Corrections must be resubmitted' : 'Statistics must be submitted',
      detail: 'The tracking window closes 5 hours after kick-off. Nothing can be submitted for this match after that.' };
  }
  return null;
}

const isLive = (card: ControlCard) => card.live?.status === 'live' || card.live?.status === 'half_time';
const needsAttention = (card: ControlCard) => card.checks.some((c) => c.state === 'fail' || c.state === 'warn');

function MatchClock({ card, now, offset }: { card: ControlCard; now: number; offset: number }) {
  const feed = card.live;
  if (!feed) return <div class="sv-board__time">{formatTime(card.match.match_time) || 'Time not set'}<small>{formatDate(card.match.match_date)}</small></div>;
  if (feed.status === 'full_time' || feed.status === 'ended' || feed.status === 'finished') return <div class="sv-board__time">Full time<small>{formatDate(card.match.match_date)}</small></div>;
  if (feed.status === 'half_time') return <div class="sv-board__time">Half time<small>Clock stopped</small></div>;
  const synced = parse(feed.clock_synced_at)?.getTime();
  // Server time is used so a wrong clock on this computer cannot move the match clock.
  const extra = feed.running && synced ? Math.max(0, Math.floor((now + offset - synced) / 1000)) : 0;
  const seconds = feed.elapsed_seconds + extra + (feed.period === 2 ? 2700 : 0);
  return <div class="sv-board__time sv-board__time--running">{clock(seconds)}<small>{feed.period === 2 ? '2nd half' : '1st half'}{feed.running ? '' : ' · paused'}</small></div>;
}

function Card({ card, now, offset, radius }: { card: ControlCard; now: number; offset: number; radius: number }) {
  const { goTab } = useSupervisor();
  const [open, setOpen] = useState(false);
  const feed = card.live;
  const failing = card.checks.filter((c) => c.state === 'fail').length;
  const warning = card.checks.filter((c) => c.state === 'warn').length;
  const lastData = feed?.own ? feed.updated_at : card.draft?.updated_at ?? null;
  const step = nextStep(card, now + offset);

  return (
    <article class={`card sv-live ${failing ? 'sv-live--fail' : warning ? 'sv-live--warn' : 'sv-live--ok'}`}>
      <header class="sv-live__head">
        <Avatar name={card.officer.name} photo={card.officer.photo} presence={card.presence} />
        <div class="sv-live__who">
          <strong>{card.officer.name}</strong>
          <PresenceLabel presence={card.presence} now={now} />
        </div>
        <div class="sv-live__state">
          <StatusChip status={card.status} />
          <Contacts officer={card.officer} />
        </div>
      </header>

      <div class="sv-board">
        <div class="sv-board__team">{card.match.home_team || 'Home team'}</div>
        <div class="sv-board__score">{feed ? `${feed.home_score} – ${feed.away_score}` : 'v'}</div>
        <div class="sv-board__team">{card.match.away_team || 'Away team'}</div>
        <MatchClock card={card} now={now} offset={offset} />
      </div>
      <div class="sv-live__venue">
        <i class="fas fa-location-dot" aria-hidden="true"></i> {place(card.match.venue, card.match.venue_state, card.match.venue_country) || 'Venue not set'}
        {card.match.competition ? <span> · {card.match.competition}</span> : null}
      </div>
      {step ? <div class="countdown-row sv-live__next"><Countdown key={step.label} to={step.at} label={step.label} doneLabel={step.doneLabel} title={step.title} detail={step.detail} /></div> : null}
      {feed && !feed.own ? <p class="info-note">The scoreboard above comes from another officer's tracker on this match.</p> : null}

      <ul class="sv-checks" aria-label="Integrity checks">
        {card.checks.map((check) => (
          <li key={check.key} class={`sv-check sv-check--${check.state}`}>
            <i class={`fas ${CHECK_ICON[check.state]}`} aria-hidden="true"></i>
            <span class="sv-check__label">{check.label}</span>
            <span class="sv-check__word">{CHECK_WORD[check.state]}</span>
            <span class="sv-check__detail">{check.detail}</span>
          </li>
        ))}
      </ul>

      <dl class="sv-facts">
        <div><dt>Events published</dt><dd>{feed?.own ? feed.events : card.draft?.events ?? 0}</dd></div>
        <div><dt>Last data</dt><dd>{lastData ? timeAgo(lastData, now) : 'None yet'}</dd></div>
        <div><dt>Distance to venue</dt><dd>{card.gps.distance_m === null ? 'No location' : distance(card.gps.distance_m)}</dd></div>
        <div><dt>Location taken</dt><dd>{card.gps.at ? `${timeAgo(card.gps.at, now)}${card.gps.accuracy_m ? ` (±${card.gps.accuracy_m} m)` : ''}` : 'Never'}</dd></div>
      </dl>

      <button type="button" class="sv-expand" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <i class={`fas fa-chevron-${open ? 'up' : 'down'}`} aria-hidden="true"></i>
        {open ? 'Hide details' : `Details: ${plural(card.assignments.length, 'assignment')}${card.feed.length ? ', latest events' : ''}`}
      </button>

      {open ? (
        <div class="sv-live__more">
          <h3>Covering</h3>
          {card.assignments.map((a) => (
            <div class="sv-row" key={a.assignment_id || a.player_name}>
              <div class="sv-row__main">
                <strong>{a.kind === 'player' ? a.player_name || 'Player' : 'Whole match (team statistics)'}</strong>
                <span class="sv-muted">{a.kind === 'player' ? [a.jersey_number ? `#${a.jersey_number}` : '', a.position, a.club_name].filter(Boolean).join(' · ') : a.club_name}{a.heatmap ? ' · Heat map' : ''}</span>
              </div>
              <StatusChip status={a.status} />
            </div>
          ))}
          <h3>Latest events</h3>
          {card.feed.length === 0 ? <p class="sv-muted">No events recorded yet.</p> : (
            <ol class="sv-events">
              {card.feed.map((event, i) => (
                <li key={i}><span class="sv-events__min">{event.minute !== null && event.minute !== '' ? `${event.minute}'` : ''}</span><span><strong>{event.label}</strong>{event.detail ? ` · ${event.detail}` : ''}{event.who ? ` · ${event.who}` : ''}{event.team ? <em> ({event.team})</em> : null}</span></li>
              ))}
            </ol>
          )}
          <p class="sv-muted">
            Lineups: home {card.lineups.home ? 'submitted' : 'not submitted'}, away {card.lineups.away ? 'submitted' : 'not submitted'}.
            Venue area: {radius} m around the registered ground{card.gps.venue ? ` (${card.gps.venue})` : ''}.
            {lastData ? ` Data last received ${formatDateTime(lastData)}.` : ''}
          </p>
          {card.match.match_id ? <button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('matches', `match:${card.match.match_id}`)}><i class="fas fa-clipboard-list" aria-hidden="true"></i> Open match</button> : null}
        </div>
      ) : null}
    </article>
  );
}

export default function LiveTab({ active }: { active: boolean }) {
  const { uid, versions, connection, goTab } = useSupervisor();
  const [beat, setBeat] = useState(0);
  const room = useLoad((signal) => operationsApi.controlRoom(uid, signal), [uid, versions.monitoring, versions.team, beat], active);
  const [filter, setFilter] = useState<Filter>('all');
  const [offset, setOffset] = useState(0);
  const now = useNow(1000, active);
  const data = room.data;

  // Presence and "data arriving" age on their own, so the board is re-read even when nothing changes.
  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') setBeat((n) => n + 1); }, 20000);
    return () => window.clearInterval(timer);
  }, [active]);
  useEffect(() => {
    const server = parse(data?.server_time)?.getTime();
    if (server) setOffset(server - Date.now());
  }, [data?.server_time]);

  if (!data) {
    if (room.error) return <div class="card"><EmptyState tone="error" title="Live monitoring could not be loaded" hint={room.error} onRetry={room.reload} /></div>;
    return <EnejiLoader label="Opening the control room…" />;
  }
  const counts = {
    all: data.cards.length,
    attention: data.cards.filter(needsAttention).length,
    live: data.cards.filter(isLive).length,
    upcoming: data.cards.filter((c) => !isLive(c) && (c.status === 'assigned' || c.status === 'accepted')).length,
  };
  const cards = data.cards.filter((c) => filter === 'all' ? true : filter === 'attention' ? needsAttention(c) : filter === 'live' ? isLive(c) : !isLive(c) && (c.status === 'assigned' || c.status === 'accepted'));

  return (
    <>
      {room.error ? <Stale error={room.error} onRetry={room.reload} /> : null}
      <div class="card">
        <SectionHead icon="fa-satellite-dish" title="Control room"
          note={`${connection.state === 'live' ? 'Updating as officers work' : 'Reconnecting, checking every 15 seconds'} · checked ${timeAgo(data.server_time, now + offset)}`}>
          <button type="button" class="btn btn-outline btn-sm" onClick={room.reload} disabled={room.loading}><i class={`fas fa-rotate ${room.loading ? 'fa-spin' : ''}`} aria-hidden="true"></i> Refresh</button>
        </SectionHead>
        <SubTabs<Filter> label="Filter officers" active={filter} onChange={setFilter} items={[
          { id: 'all', label: `All (${counts.all})` },
          { id: 'attention', label: 'Needs attention', badge: counts.attention, badgeTone: 'red' },
          { id: 'live', label: `Live (${counts.live})` },
          { id: 'upcoming', label: `Coming up (${counts.upcoming})` },
        ]} />
        <p class="sv-muted">
          Cards show officers with work from 24 hours before kickoff until the match is over. Online means a signal in the last {data.thresholds.online_seconds} seconds.
          Data counts as stopped after {data.thresholds.stale_seconds} seconds without an update during play.
        </p>
      </div>

      {cards.length === 0 ? (
        <div class="card">
          <EmptyState icon="fa-tower-broadcast" title={data.cards.length ? 'No officer matches this filter' : 'No officer is on a match right now'}
            hint={data.cards.length ? undefined : 'Cards appear a day before each assigned kickoff.'}>
            {!data.cards.length ? <button type="button" class="btn btn-primary btn-sm" onClick={() => goTab('matches')}>Assign officers</button> : null}
          </EmptyState>
        </div>
      ) : (
        <div class="sv-live-grid">
          {cards.map((card) => <Card key={card.key} card={card} now={now} offset={offset} radius={data.thresholds.venue_radius_m} />)}
        </div>
      )}

      <div class="card">
        <SectionHead icon="fa-user-clock" title="Team without a current match" note={plural(data.standby.length, 'officer')} />
        {data.standby.length === 0 ? <p class="sv-muted">Everyone on your team is on a match above.</p> : data.standby.map((officer) => (
          <div class="sv-row" key={officer.id}>
            <Avatar name={officer.name} photo={officer.photo} presence={officer.presence} size={36} />
            <div class="sv-row__main"><strong>{officer.name}</strong><PresenceLabel presence={officer.presence} now={now} /></div>
            {officer.available === false ? <Tag tone="grey">Unavailable</Tag> : null}
            <Contacts officer={officer} />
          </div>
        ))}
      </div>
    </>
  );
}
