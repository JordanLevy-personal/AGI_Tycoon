import type { ActiveTrainingRunView } from '../modelLaboratoryView';

export interface TrainingCurveProps {
  readonly run: ActiveTrainingRunView;
}

function curvePoints(run: ActiveTrainingRunView): string {
  const maximumLoss = Math.max(
    1,
    ...run.checkpoints.map((checkpoint) => checkpoint.loss),
  );
  return run.checkpoints
    .map((checkpoint) => {
      const x = 10 + (checkpoint.progressPercent / 100) * 300;
      const y = 110 - (checkpoint.loss / maximumLoss) * 100;
      return `${x},${y}`;
    })
    .join(' ');
}

export function TrainingCurve({ run }: TrainingCurveProps) {
  const label = `${run.modelName} training loss curve with ${run.checkpoints.length} checkpoints`;

  return (
    <figure className="panel">
      <figcaption className="panel-title">TRAINING LOSS</figcaption>
      {run.checkpoints.length > 0 ? (
        <svg
          viewBox="0 0 320 120"
          width="100%"
          height="120"
          role="img"
          aria-label={label}
        >
          <title>{label}</title>
          <line x1="10" y1="110" x2="310" y2="110" stroke="currentColor" />
          <polyline
            points={curvePoints(run)}
            fill="none"
            stroke="#5ccfe6"
            strokeWidth="3"
          />
        </svg>
      ) : (
        <div className="dim">No checkpoint has been crossed.</div>
      )}
      <ol aria-label="Training checkpoint loss values">
        {run.checkpoints.map((checkpoint) => (
          <li key={`${checkpoint.progressPercent}:${checkpoint.investedGpuDays}`}>
            Checkpoint {checkpoint.progressPercent}% ·{' '}
            {checkpoint.investedGpuDays} GPU-days · loss {checkpoint.loss}
          </li>
        ))}
      </ol>
    </figure>
  );
}
