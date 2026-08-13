import type { PlayerAction } from '../../engine/types';
import {
  createSetDataPolicyAction,
  type DataPolicyView,
} from '../usersDataView';

const POLICY_ORDER = [
  'zero-retention',
  'opt-in-retention',
  'standard-retention',
] as const;

export interface DataPolicyControlProps {
  readonly policy: DataPolicyView;
  readonly act: (action: PlayerAction) => string[];
  readonly onFeedback: (message: string) => void;
}

export function DataPolicyControl({
  policy,
  act,
  onFeedback,
}: DataPolicyControlProps) {
  const options = POLICY_ORDER.flatMap((retention) => {
    const option = policy.options.find((candidate) => candidate.id === retention);
    return option ? [option] : [];
  });
  return (
    <fieldset className="panel users-data-controls">
      <legend className="panel-title">DATA POLICY</legend>
      <div className="dim">
        This public consent choice changes data availability and user trust.
        Published cohorts keep the policy ID in the offer they accepted.
      </div>
      <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
        {options.map((option) => (
          <label key={option.id} htmlFor={`data-policy-${option.id}`}>
            <span style={{ display: 'flex', gap: 8, alignItems: 'start' }}>
              <input
                id={`data-policy-${option.id}`}
                type="radio"
                name="data-policy-retention"
                value={option.id}
                checked={option.selected}
                onChange={() => {
                  const action = createSetDataPolicyAction({
                    retention: option.id,
                  });
                  if (!action) return;
                  const warnings = act(action);
                  onFeedback(
                    warnings.length > 0
                      ? warnings.join(' ')
                      : `Data policy set to ${option.label}.`,
                  );
                }}
              />
              <span>
                <span className="panel-title">{option.label}</span>
                <span className="dim" style={{ display: 'block' }}>
                  {option.description}
                </span>
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
