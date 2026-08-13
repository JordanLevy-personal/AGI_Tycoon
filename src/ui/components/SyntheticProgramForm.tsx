import type { PlayerAction } from '../../engine/types';
import {
  createAdjustSyntheticDataProgramAction,
  createStartSyntheticDataProgramAction,
  createStopSyntheticDataProgramAction,
  type SyntheticProgramView,
  type UsersDataModelOption,
} from '../usersDataView';

export interface SyntheticProgramDraft {
  readonly programId: string;
  readonly generatorModelId: string;
  readonly computePerDay: number;
  readonly cashPerDay: number;
  readonly curationProgramId: string;
}

export interface SyntheticProgramFormProps {
  readonly draft: SyntheticProgramDraft;
  readonly programs: readonly SyntheticProgramView[];
  readonly generators: readonly Omit<UsersDataModelOption, 'serving'>[];
  readonly feedback: string;
  readonly onDraftChange: (draft: SyntheticProgramDraft) => void;
  readonly onFeedback: (message: string) => void;
  readonly act: (action: PlayerAction) => string[];
}

function numberInput(value: string): number {
  return value.trim() === '' ? Number.NaN : Number(value);
}

function exactNumber(value: number, fractionDigits = 0): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

function exactMoney(value: number): string {
  return `$${value.toLocaleString('en-US', {
    maximumFractionDigits: 2,
  })}`;
}

export function SyntheticProgramForm({
  draft,
  programs,
  generators,
  feedback,
  onDraftChange,
  onFeedback,
  act,
}: SyntheticProgramFormProps) {
  const update = <TKey extends keyof SyntheticProgramDraft>(
    key: TKey,
    value: SyntheticProgramDraft[TKey],
  ) => onDraftChange({ ...draft, [key]: value });

  const submit = () => {
    const input = {
      generatorModelId: draft.generatorModelId,
      computePerDay: draft.computePerDay,
      cashPerDay: draft.cashPerDay,
      curationProgramId: draft.curationProgramId,
    };
    const action = draft.programId
      ? createAdjustSyntheticDataProgramAction({
          programId: draft.programId,
          ...input,
        })
      : createStartSyntheticDataProgramAction(input);
    if (!action) {
      onFeedback('Choose a serving generator and valid non-negative daily budgets.');
      return;
    }
    const warnings = act(action);
    onFeedback(
      warnings.length > 0
        ? warnings.join(' ')
        : draft.programId
          ? 'The synthetic data program was adjusted.'
          : 'The synthetic data program started.',
    );
  };

  const stop = (programId: string) => {
    const action = createStopSyntheticDataProgramAction({ programId });
    if (!action) return;
    const warnings = act(action);
    onFeedback(
      warnings.length > 0
        ? warnings.join(' ')
        : 'The synthetic data program stopped.',
    );
  };

  return (
    <fieldset className="panel users-data-controls">
      <legend className="panel-title">SYNTHETIC DATA</legend>
      <div className="dim">
        Synthetic output consumes settled compute and cash. Generator quality,
        curation, and repeated synthetic material affect the stored corpus result.
      </div>
      <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
        <label htmlFor="synthetic-program-existing">
          Program to adjust (leave blank to start a new program)
        </label>
        <select
          id="synthetic-program-existing"
          value={draft.programId}
          onChange={(event) => {
            const id = event.target.value;
            const program = programs.find((candidate) => candidate.id === id);
            onDraftChange(
              program
                ? {
                    programId: program.id,
                    generatorModelId: program.generatorModelId,
                    computePerDay: program.computePerDay,
                    cashPerDay: program.cashPerDay,
                    curationProgramId: program.curationProgramId ?? '',
                  }
                : { ...draft, programId: '' },
            );
          }}
        >
          <option value="">New program</option>
          {programs.map((program) => (
            <option key={program.id} value={program.id}>
              {program.id} · {program.generatorLabel}
            </option>
          ))}
        </select>

        <label htmlFor="synthetic-program-generator">Generator model</label>
        <select
          id="synthetic-program-generator"
          value={draft.generatorModelId}
          onChange={(event) => update('generatorModelId', event.target.value)}
        >
          {generators.map((generator) => (
            <option key={generator.modelId} value={generator.modelId}>
              {generator.label}
            </option>
          ))}
        </select>

        <label htmlFor="synthetic-program-compute">Compute per day</label>
        <input
          id="synthetic-program-compute"
          type="number"
          min={0}
          value={draft.computePerDay}
          onChange={(event) => update('computePerDay', numberInput(event.target.value))}
        />

        <label htmlFor="synthetic-program-cash">Cash per day ($)</label>
        <input
          id="synthetic-program-cash"
          type="number"
          min={0}
          value={draft.cashPerDay}
          onChange={(event) => update('cashPerDay', numberInput(event.target.value))}
        />

        <label htmlFor="synthetic-program-curation">Curation program ID</label>
        <input
          id="synthetic-program-curation"
          value={draft.curationProgramId}
          onChange={(event) => update('curationProgramId', event.target.value)}
        />

        <button className="btn-primary" type="button" onClick={submit}>
          {draft.programId ? 'Adjust program' : 'Start program'}
        </button>
        <div aria-live="polite" className="dim">
          {feedback}
        </div>
      </div>

      {programs.length > 0 ? (
        <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          <div className="panel-title">ACTIVE PROGRAMS</div>
          <div className="users-data-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>PROGRAM</th>
                  <th>GENERATOR</th>
                  <th className="num">COMPUTE REQUESTED</th>
                  <th className="num">COMPUTE ACTUAL</th>
                  <th className="num">CASH REQUESTED</th>
                  <th className="num">CASH ACTUAL</th>
                  <th className="num">OUTPUT TOKENS</th>
                  <th className="num">OUTPUT QUALITY</th>
                  <th>SETTLEMENT</th>
                  <th>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {programs.map((program) => {
                  const settled = program.settlement;
                  return (
                    <tr key={program.id}>
                      <th scope="row">{program.id}</th>
                      <td>{program.generatorLabel}</td>
                      <td className="num">
                        {exactNumber(
                          settled?.requestedCompute ?? program.computePerDay,
                        )}
                      </td>
                      <td className="num">
                        {settled ? exactNumber(settled.actualCompute) : '—'}
                      </td>
                      <td className="num">
                        {exactMoney(
                          settled?.requestedCash ?? program.cashPerDay,
                        )}
                      </td>
                      <td className="num">
                        {settled ? exactMoney(settled.actualCash) : '—'}
                      </td>
                      <td className="num">
                        {settled
                          ? `${exactNumber(settled.outputTokensB, 3)}B`
                          : '—'}
                      </td>
                      <td className="num">
                        {settled
                          ? exactNumber(settled.outputQuality, 2)
                          : '—'}
                      </td>
                      <td>
                        {settled
                          ? `${settled.status.toUpperCase()} · ${settled.reason}`
                          : 'Pending first settlement.'}
                      </td>
                      <td>
                        <button
                          className="btn"
                          type="button"
                          onClick={() => stop(program.id)}
                        >
                          Stop
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}
