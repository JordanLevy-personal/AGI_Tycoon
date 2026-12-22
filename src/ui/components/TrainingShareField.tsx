import { oneDecimal } from '../format';
import type { TrainingSharePlan } from '../trainingSharePlan';

export interface TrainingShareFieldProps {
  readonly sharePlan: TrainingSharePlan;
  readonly onChange: (sharePercent: number) => void;
}

const INPUT_ID = 'model-lab-initial-share';
const PREVIEW_ID = 'model-lab-initial-share-preview';

/** Lets the player split idle GPUs before a new run takes them from others. */
export function TrainingShareField({
  sharePlan,
  onChange,
}: TrainingShareFieldProps) {
  if (sharePlan.existingRuns.length === 0) return null;
  const share = oneDecimal(sharePlan.sharePercent);

  return (
    <div>
      <label htmlFor={INPUT_ID}>Share of idle GPUs: {`${share}%`}</label>
      <input
        id={INPUT_ID}
        type="range"
        min={0}
        max={100}
        step={1}
        value={sharePlan.sharePercent}
        aria-valuetext={`${share}% of idle GPUs`}
        aria-describedby={PREVIEW_ID}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <div id={PREVIEW_ID} className="dim num" aria-live="polite">
        {sharePlan.existingRuns.map((run) => (
          <div key={run.runId}>
            {`${run.modelName}: ${oneDecimal(run.before)}% → ${oneDecimal(run.after)}%`}
          </div>
        ))}
      </div>
      {sharePlan.pausedModelNames.map((modelName) => (
        <div className="warn" role="alert" key={modelName}>
          {`${modelName} will pause until you give it a share.`}
        </div>
      ))}
    </div>
  );
}
