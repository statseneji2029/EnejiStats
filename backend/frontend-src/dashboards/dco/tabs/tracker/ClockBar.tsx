/**
 * Match card shared by the club and player trackers: the fixture, the score, the match clock and
 * its controls in one compact block.
 *
 * The clock cannot be started before the scheduled kick-off: until then the Start button is locked
 * and shows the time left. The server applies the same rule to anything published live.
 */
import type { ComponentChildren } from 'preact';
import { formatRemaining, useCountdown } from '../../components/Countdown';
import { clock as formatClock } from '../../lib/format';
import type { Side } from '../../types';
import { minuteLabel, type MatchClock } from './useMatchClock';

const PHASE_LABEL = { pre: 'Not started', first_half: '1st half', half_time: 'Half time', second_half: '2nd half', full_time: 'Full time' } as const;

export interface ClockBarProps {
  /** Heading of the card, e.g. "Player stats tracker". */
  title: string;
  /** Competition, venue and date, shown small under the clock. */
  meta?: string;
  /** Status chips on the right of the heading (sync, location, lineups). */
  aside?: ComponentChildren;
  clock: MatchClock; homeTeam: string; awayTeam: string; home: number; away: number;
  /** Scheduled kick-off in milliseconds; null when the fixture has no date or time. */
  kickoffAt: number | null;
  /** Words for the scheduled kick-off, e.g. "4:00 PM". */
  kickoffLabel?: string;
  /** Manual score buttons (player tracker). Left out when the score is worked out from recorded goals. */
  onScore?: (side: Side, delta: 1 | -1) => void;
  /** Shown between the score and the clock, e.g. possession on the club tracker. */
  children?: ComponentChildren;
  onFullTime: () => void;
  locked?: boolean;
}

export default function ClockBar({ title, meta, aside, clock, homeTeam, awayTeam, home, away, kickoffAt, kickoffLabel, onScore, children, onFullTime, locked }: ClockBarProps) {
  const { phase, running } = clock;
  // Only counts while the match has not started; afterwards the lock no longer applies.
  const left = useCountdown(phase === 'pre' ? kickoffAt : null);
  const early = phase === 'pre' && kickoffAt !== null && left > 0;
  const confirmThen = (message: string, action: () => void) => { if (window.confirm(message)) action(); };
  const kickOff = () => { if (kickoffAt === null || Date.now() >= kickoffAt) clock.kickOff(); };
  const score = (side: Side, value: number) => (
    <span class="tk-match__score-box">
      {onScore ? <button type="button" class="tk-match__step" aria-label={`Remove a goal for ${side === 'home' ? homeTeam : awayTeam}`} disabled={!value} onClick={() => onScore(side, -1)}>−</button> : null}
      <span class="tk-match__score">{value}</span>
      {onScore ? <button type="button" class="tk-match__step" aria-label={`Add a goal for ${side === 'home' ? homeTeam : awayTeam}`} disabled={!clock.started} onClick={() => onScore(side, 1)}>+</button> : null}
    </span>
  );
  return (
    <section class={`tk-match tk-match--${phase}`} aria-label="Match">
      <header class="tk-match__head">
        <span class="tk-match__title"><i class="fas fa-chart-simple" aria-hidden="true"></i> {title}</span>
        {aside ? <span class="tk-match__aside">{aside}</span> : null}
      </header>
      <div class="tk-match__match" aria-live="polite" aria-label={`${homeTeam} ${home}, ${awayTeam} ${away}`}>
        <span class="tk-match__team tk-match__team--home"><small>Home</small>{homeTeam || 'Home'}</span>
        {score('home', home)}
        <span class="tk-match__vs" aria-hidden="true">–</span>
        {score('away', away)}
        <span class="tk-match__team tk-match__team--away"><small>Away</small>{awayTeam || 'Away'}</span>
      </div>
      {children}
      <div class="tk-match__timer">
        <span class="tk-match__time" role="timer" aria-label="Match clock">{formatClock(clock.seconds)}</span>
        <span class={`tk-match__half tk-match__half--${phase}`}>{running ? <span class="dc-live-dot" aria-hidden="true"></span> : null}{PHASE_LABEL[phase]}{clock.started && phase !== 'half_time' && phase !== 'full_time' ? ` · ${minuteLabel(clock.period, clock.seconds)}` : ''}{clock.inPlay && !running ? ' · paused' : ''}</span>
        <span class="tk-match__controls">
          {phase === 'pre' ? <button type="button" class="tk-match__btn tk-match__btn--go" disabled={locked || early} onClick={kickOff} title={early ? 'The match clock cannot start before the scheduled kick-off' : undefined}><i class={`fas ${early ? 'fa-lock' : 'fa-play'}`} aria-hidden="true"></i> {early ? `Starts in ${formatRemaining(left)}` : 'Kick off'}</button> : null}
          {clock.inPlay ? (running
            ? <button type="button" class="tk-match__btn" onClick={clock.pause}><i class="fas fa-pause" aria-hidden="true"></i> Pause</button>
            : <button type="button" class="tk-match__btn tk-match__btn--go" onClick={clock.resume}><i class="fas fa-play" aria-hidden="true"></i> Resume</button>) : null}
          {phase === 'first_half' ? <button type="button" class="tk-match__btn tk-match__btn--warn" onClick={() => confirmThen('End the first half?', clock.endFirstHalf)}><i class="fas fa-flag" aria-hidden="true"></i> Half time</button> : null}
          {phase === 'half_time' ? <button type="button" class="tk-match__btn tk-match__btn--go" onClick={clock.startSecondHalf}><i class="fas fa-play" aria-hidden="true"></i> 2nd half</button> : null}
          {phase === 'second_half' ? <button type="button" class="tk-match__btn tk-match__btn--stop" onClick={() => confirmThen('Blow the final whistle? You will review the match before it is submitted.', onFullTime)}><i class="fas fa-flag-checkered" aria-hidden="true"></i> Full time</button> : null}
          {phase === 'full_time' ? <button type="button" class="tk-match__btn" disabled={locked} onClick={clock.reopen}><i class="fas fa-rotate-left" aria-hidden="true"></i> Back to 2nd half</button> : null}
        </span>
      </div>
      {early ? <p class="tk-match__lock" role="status"><i class="fas fa-lock" aria-hidden="true"></i> The match clock unlocks at the scheduled kick-off{kickoffLabel ? ` (${kickoffLabel})` : ''}. Use the time to confirm each player's position and starting status.</p> : null}
      {meta ? <p class="tk-match__meta">{meta}</p> : null}
    </section>
  );
}
