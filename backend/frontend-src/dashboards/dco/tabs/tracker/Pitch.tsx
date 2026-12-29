/** Football pitch for placing an action on the heatmap. Coordinates are 0–1 from the top-left corner. */
import type { PlayerEvent } from '../../types';

export interface PitchProps { direction: 'left-to-right' | 'right-to-left'; points: PlayerEvent[]; onPick?: (x: number, y: number) => void; }

export default function Pitch({ direction, points, onPick }: PitchProps) {
  const pick = (event: MouseEvent) => {
    if (!onPick) return;
    const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
    onPick(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)), Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)));
  };
  return (
    <div class="tk-pitch">
      <svg viewBox="0 0 105 68" role={onPick ? 'button' : 'img'} aria-label={onPick ? 'Pitch. Tap where the action happened.' : 'Recorded action positions'} onClick={pick} class={onPick ? 'is-pickable' : ''}>
        <rect x="0" y="0" width="105" height="68" fill="#2f8f52" />
        {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={i * 17.5} y="0" width="8.75" height="68" fill="rgba(255,255,255,.05)" />)}
        <g fill="none" stroke="#fff" stroke-width=".45" opacity=".9">
          <rect x=".6" y=".6" width="103.8" height="66.8" />
          <line x1="52.5" y1=".6" x2="52.5" y2="67.4" /><circle cx="52.5" cy="34" r="9.15" />
          <rect x=".6" y="13.85" width="16.5" height="40.3" /><rect x=".6" y="24.85" width="5.5" height="18.3" />
          <rect x="87.9" y="13.85" width="16.5" height="40.3" /><rect x="98.9" y="24.85" width="5.5" height="18.3" />
        </g>
        <circle cx="52.5" cy="34" r=".7" fill="#fff" />
        {points.filter((p) => p.location).map((p) => <circle key={p.eventId} cx={p.location!.x * 105} cy={p.location!.y * 68} r="1.5" fill="#ffd700" stroke="#0f172a" stroke-width=".3" opacity=".9" />)}
      </svg>
      <div class="tk-pitch__dir"><i class={`fas fa-arrow-${direction === 'left-to-right' ? 'right' : 'left'}-long`} aria-hidden="true"></i> Attacking {direction === 'left-to-right' ? 'left to right' : 'right to left'}</div>
    </div>
  );
}
