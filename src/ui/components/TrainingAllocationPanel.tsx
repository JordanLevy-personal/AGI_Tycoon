import {
  createSetTrainingAllocationAction,
  type ActiveTrainingView,
  type SetTrainingAllocationAction,
} from '../modelLaboratoryView';

export interface TrainingAllocationPanelProps {
  readonly view: ActiveTrainingView;
  readonly onAction: (action: SetTrainingAllocationAction) => void;
}

export function TrainingAllocationPanel({
  view,
  onAction,
}: TrainingAllocationPanelProps) {
  const totalId = 'training-allocation-total';

  return (
    <fieldset className="panel">
      <legend className="panel-title">TRAINING ALLOCATION</legend>
      <div className="dim num">
        {view.assignableGpus} GPUs are assignable after serving protection.
      </div>
      <div style={{ display: 'grid', gap: 12 }}>
        {view.rows.map((run) => {
          const inputId = `training-allocation-${run.runId}`;
          return (
            <div key={run.runId}>
              <label htmlFor={inputId}>
                {run.modelName}: {run.sharePercent}%
              </label>
              <input
                id={inputId}
                type="range"
                min={0}
                max={100}
                step={1}
                value={run.sharePercent}
                aria-valuetext={`${run.sharePercent}% of assignable GPUs`}
                aria-describedby={totalId}
                onChange={(event) => {
                  const action = createSetTrainingAllocationAction({
                    runId: run.runId,
                    sharePercent: Number(event.target.value),
                  });
                  if (action) onAction(action);
                }}
              />
              <div className="dim num">
                {run.assignedGpus} GPUs assigned · {run.progressPercent}% complete
              </div>
            </div>
          );
        })}
      </div>
      <output id={totalId} aria-live="polite">
        Total allocation: {view.totalSharePercent}% · remaining:{' '}
        {view.remainingSharePercent}%
      </output>
      {view.allocationIssue ? (
        <div className="warn" role="alert">
          {view.allocationIssue.message}
        </div>
      ) : null}
    </fieldset>
  );
}
