/**
 * ChoiceMatrix — records an action in one tap.
 *
 * A metric with outcomes is laid out as a small table: one row per type, one button per outcome.
 * A success is a green tick, a failure a red cross, anything else a grey mark, so the officer never
 * has to read a label during play. A metric without outcomes is a plain row of type buttons.
 */
import { outcomeTone, type Metric, type Tone } from './metrics';

const ICON: Record<Tone, string> = { ok: 'fa-check', bad: 'fa-xmark', neutral: 'fa-minus' };

export interface ChoiceMatrixProps {
  metric: Metric;
  /** Types that are chosen for the officer (for example a second yellow card). */
  hideTypes?: string[];
  onPick: (outcome: string | null, type: string) => void;
}

export default function ChoiceMatrix({ metric, hideTypes = [], onPick }: ChoiceMatrixProps) {
  const types = metric.types.filter(([key]) => !hideTypes.includes(key));
  const outcomes = metric.outcomes ?? [];
  if (!outcomes.length) {
    return (
      <div class="tk-choices">
        {types.map(([key, text]) => <button type="button" key={key} class="tk-choice" onClick={() => onPick(null, key)}>{text}</button>)}
      </div>
    );
  }
  const binary = outcomes.length === 2;
  return (
    <div class={`tk-matrix ${binary ? 'tk-matrix--binary' : ''}`} style={`--tk-cols:${outcomes.length}`} role="group" aria-label={`${metric.label}: choose the outcome`}>
      <div class="tk-matrix__row tk-matrix__row--head" aria-hidden="true">
        <span></span>
        {outcomes.map(([key, text]) => <span key={key} class={`tk-matrix__head tk-matrix__head--${outcomeTone(metric.key, key)}`}>{text}</span>)}
      </div>
      {types.map(([type, typeText]) => (
        <div class="tk-matrix__row" key={type}>
          <span class="tk-matrix__type">{typeText}</span>
          {outcomes.map(([outcome, outcomeText]) => {
            const tone = outcomeTone(metric.key, outcome);
            return (
              <button type="button" key={outcome} class={`tk-oc tk-oc--${tone}`} aria-label={`${typeText}: ${outcomeText}`} title={`${typeText}: ${outcomeText}`} onClick={() => onPick(outcome, type)}>
                <i class={`fas ${ICON[tone]}`} aria-hidden="true"></i>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
