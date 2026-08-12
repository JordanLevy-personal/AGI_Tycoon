import type { CompletedModelIdentityView } from '../modelLaboratoryView';

export interface ModelIdentityCardProps {
  readonly view: CompletedModelIdentityView;
}

export function ModelIdentityCard({ view }: ModelIdentityCardProps) {
  return (
    <section className="panel" aria-label="Model identity">
      <div className="panel-title">{view.modelName} IDENTITY</div>
      <div className="num">
        Compatibility capability: {view.compatibilityCapability}
      </div>

      <div className="model-laboratory-scroll">
        <table className="data-table">
          <caption>REALIZED BENCHMARKS</caption>
          <thead>
            <tr>
              <th>BENCHMARK</th>
              <th className="num">VALUE</th>
            </tr>
          </thead>
          <tbody>
            {view.benchmarks.map((benchmark) => (
              <tr key={benchmark.id}>
                <th scope="row">{benchmark.id}</th>
                <td className="num">{benchmark.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section aria-label="Architecture traits">
        <h3>TRAITS</h3>
        <ul>
          {view.traits.map((trait) => (
            <li key={trait.id}>
              {trait.label}: {trait.description} ({trait.strength})
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Earned perceptions">
        <h3>PERCEPTIONS</h3>
        <dl>
          {Object.entries(view.perceptions).map(([perception, value]) => (
            <div key={perception}>
              <dt>{perception}</dt>
              <dd className="num">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-label="Model provenance">
        <h3>PROVENANCE</h3>
        <dl>
          <dt>Actor</dt>
          <dd>{view.provenance.actorId}</dd>
          <dt>Run sequence</dt>
          <dd className="num">{view.provenance.runSequence}</dd>
          <dt>Plan</dt>
          <dd>{view.provenance.planId}</dd>
          <dt>Architecture</dt>
          <dd>{view.provenance.architectureId}</dd>
          <dt>Ruleset</dt>
          <dd>{view.provenance.rulesetId}</dd>
          <dt>Seed</dt>
          <dd className="num">{view.provenance.seed}</dd>
          <dt>Corpora</dt>
          <dd>{view.provenance.corpusIds.join(', ')}</dd>
        </dl>
      </section>
    </section>
  );
}
