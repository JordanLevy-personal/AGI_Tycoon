import type { PlayerAction } from '../../engine/types';
import { num, pct } from '../format';
import {
  createSetCorpusSelectionAction,
  type CorpusInventoryView,
} from '../usersDataView';

export interface CorpusInventoryProps {
  readonly corpus: CorpusInventoryView;
  readonly act: (action: PlayerAction) => string[];
  readonly onFeedback: (message: string) => void;
}

function quality(value: number | undefined): string {
  return value === undefined ? '--' : pct(value);
}

export function CorpusInventory({
  corpus,
  act,
  onFeedback,
}: CorpusInventoryProps) {
  const applySelection = (
    selectedSourceIds: readonly string[],
    curationStrength: number,
  ) => {
    const action = createSetCorpusSelectionAction({
      selectedSourceIds,
      curationStrength,
    });
    if (!action) {
      onFeedback('Select owned corpus sources and a curation strength from 0 to 1.');
      return;
    }
    const warnings = act(action);
    onFeedback(
      warnings.length > 0
        ? warnings.join(' ')
        : 'The corpus selection was updated.',
    );
  };

  return (
    <section className="panel users-data-controls">
      <div className="users-data-scroll">
        <table className="data-table">
          <caption>CORPUS INVENTORY</caption>
          <thead>
            <tr>
              <th>USE</th>
              <th>SOURCE</th>
              <th>PROVENANCE</th>
              <th>DOMAIN</th>
              <th className="num">TOKENS (B)</th>
              <th className="num">QUALITY</th>
              <th className="num">FRESHNESS</th>
              <th className="num">CONSENT QUALITY</th>
            </tr>
          </thead>
          <tbody>
            {corpus.rows.map((row) => {
              const provenance = row.provenance;
              const domain = row.domain;
              const tokensB = row.tokensB;
              const qualityValue = row.quality;
              const freshness = row.freshness;
              const consentQuality = row.consentQuality;
              return (
                <tr key={row.sourceId}>
                  <td>
                    <input
                      type="checkbox"
                      checked={row.selected}
                      aria-label={`Use ${row.sourceId} in the selected corpus`}
                      onChange={(event) => {
                        const next = event.target.checked
                          ? [...corpus.selectedSourceIds, row.sourceId]
                          : corpus.selectedSourceIds.filter(
                              (sourceId) => sourceId !== row.sourceId,
                            );
                        applySelection(next, corpus.curationStrength);
                      }}
                    />
                  </td>
                  <th scope="row">{row.sourceId}</th>
                  <td>{provenance}</td>
                  <td>{domain}</td>
                  <td className="num">{num(tokensB, 2)}</td>
                  <td className="num">{pct(qualityValue)}</td>
                  <td className="num">{pct(freshness)}</td>
                  <td className="num">{pct(consentQuality)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <label htmlFor="corpus-curation-strength">Curation strength (0 to 1)</label>
      <input
        id="corpus-curation-strength"
        type="number"
        min={0}
        max={1}
        step={0.05}
        value={corpus.curationStrength}
        onChange={(event) =>
          applySelection(corpus.selectedSourceIds, Number(event.target.value))
        }
      />

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: 8,
          marginTop: 12,
        }}
      >
        <div>
          <div className="dim">TOTAL TOKENS</div>
          <div className="num">
            {corpus.totalTokensB === undefined
              ? '--'
              : `${num(corpus.totalTokensB, 2)}B`}
          </div>
        </div>
        <div>
          <div className="dim">USABLE TOKENS</div>
          <div className="num">
            {corpus.usableTokensB === undefined
              ? '--'
              : `${num(corpus.usableTokensB, 2)}B`}
          </div>
        </div>
        <div>
          <div className="dim">USABLE QUALITY</div>
          <div className="num">{quality(corpus.usableQuality)}</div>
        </div>
        <div>
          <div className="dim">FRESHNESS</div>
          <div className="num">{quality(corpus.freshness)}</div>
        </div>
        <div>
          <div className="dim">CONSENT QUALITY</div>
          <div className="num">{quality(corpus.consentQuality)}</div>
        </div>
        <div>
          <div className="dim">COLLAPSE RISK</div>
          <div className="num">{quality(corpus.collapseRisk)}</div>
        </div>
      </div>

      <details style={{ marginTop: 10 }}>
        <summary>{corpus.reasons.length} stored quality reasons</summary>
        {corpus.reasons.length === 0 ? (
          <div className="dim">Quality settles after a data-economy tick.</div>
        ) : (
          <ul>
            {corpus.reasons.map((reason) => (
              <li key={reason.code}>
                {reason.message}{' '}
                <span className="num dim">factor {num(reason.appliedFactor, 3)}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}
