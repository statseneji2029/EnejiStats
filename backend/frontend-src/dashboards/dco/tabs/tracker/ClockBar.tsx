/** Scoreboard and match clock controls shared by the club and player trackers. */
import type { ComponentChildren } from 'preact';
import { clock as formatClock } from '../../lib/format';
import { minuteLabel, type MatchClock } from './useMatchClock';

const PHASE_LABEL = { pre: 'Not started', first_half: 'First half', half_time: 'Half time', second_half: 'Second half', full_time: 'Full time' } as const;

export interface ClockBarProps {
  clock: MatchClock; homeTeam: string; awayTeam: string; home: number; away: number;
  /** Shown under the score, e.g. manual score steppers on the player tracker. */
  children?: ComponentChildren;
  onFullTime: () => void;
  locked?: boolean;
}

export default function ClockBar({ clock, homeTeam, awayTeam, home, away, children, onFullTime, locked }: ClockBarProps) {
  const { phase, running } = clock;
  const confirmThen = (message: string, action: () => void) => { if (window.confirm(message)) action(); };
  return (
    <div class={`tk-board tk-board--${phase}`}>
      <div class="tk-board__teams">
        <div class="tk-board__team tk-board__team--home"><span class="tk-board__side">Home</span><span class="tk-board__name">{homeTeam || 'Home'}</span></div>
        <div class="tk-board__score" aria-live="polite" aria-label={`Score ${home} to ${away}`}><span>{home}</span><span class="tk-board__dash">–</span><span>{away}</span></div>
        <div class="tk-board__team tk-board__team--away"><span class="tk-board__side">Away</span><span class="tk-board__name">{awayTeam || 'Away'}</span></div>
      </div>
      {children}
      <div class="tk-board__clock">
        <span class={`tk-phase tk-phase--${phase}`}>{running ? <span class="dc-live-dot" aria-hidden="true"></span> : null}{PHASE_LABEL[phase]}{clock.inPlay && !running ? ' · paused' : ''}</span>
        <span class="tk-time" role="timer" aria-label="Match clock">{formatClock(clock.seconds)}</span>
        <span class="tk-minute">{clock.started ? minuteLabel(clock.period, clock.seconds) : '—'}</span>
      </div>
      <div class="tk-board__controls">
        {phase === 'pre' ? <button type="button" class="btn btn-primary" disabled={locked} onClick={clock.kickOff}><i class="fas fa-play" aria-hidden="true"></i> Kick off</button> : null}
        {clock.inPlay ? (running
          ? <button type="button" class="btn btn-outline" onClick={clock.pause}><i class="fas fa-pause" aria-hidden="true"></i> Pause</button>
          : <button type="button" class="btn btn-primary" onClick={clock.resume}><i class="fas fa-play" aria-hidden="true"></i> Resume</button>) : null}
        {phase === 'first_half' ? <button type="button" class="btn btn-warn-outline" onClick={() => confirmThen('End the first half?', clock.endFirstHalf)}><i class="fas fa-flag" aria-hidden="true"></i> Half time</button> : null}
        {phase === 'half_time' ? <button type="button" class="btn btn-primary" onClick={clock.startSecondHalf}><i class="fas fa-play" aria-hidden="true"></i> Start second half</button> : null}
        {phase === 'second_half' ? <button type="button" class="btn btn-danger" onClick={() => confirmThen('Blow the final whistle? You will review the match before it is submitted.', onFullTime)}><i class="fas fa-flag-checkered" aria-hidden="true"></i> Final whistle</button> : null}
        {phase === 'full_time' ? <button type="button" class="btn btn-outline" disabled={locked} onClick={clock.reopen}><i class="fas fa-rotate-left" aria-hidden="true"></i> Back to second half</button> : null}
      </div>
    </div>
  );
}
