import { useMemo, useState } from 'react';
import { currentDay } from '../../engine/state';
import { CorpusInventory } from '../components/CorpusInventory';
import { DataPolicyControl } from '../components/DataPolicyControl';
import {
  SubscriptionOfferForm,
  type SubscriptionOfferDraft,
} from '../components/SubscriptionOfferForm';
import {
  SyntheticProgramForm,
  type SyntheticProgramDraft,
} from '../components/SyntheticProgramForm';
import { UserCohortLedger } from '../components/UserCohortLedger';
import { num } from '../format';
import { useGame } from '../store';
import { buildUsersDataView } from '../usersDataView';

const EMPTY_OFFER: SubscriptionOfferDraft = {
  subscriptionPlanId: '',
  modelId: '',
  segmentId: 'developers',
  kind: 'paid-api',
  pricePerMonth: 0,
  includedTokens: 0,
  overagePrice: 10,
  durationDays: 90,
  dataPolicyId: '',
};

const EMPTY_SYNTHETIC_PROGRAM: SyntheticProgramDraft = {
  programId: '',
  generatorModelId: '',
  computePerDay: 0,
  cashPerDay: 0,
  curationProgramId: '',
};

export function UsersDataTab() {
  const game = useGame();
  const { state, act } = game;
  const lastUserEconomy = game.lastUserEconomy;
  const lastDataEconomy = game.lastDataEconomy;
  const [offerDraft, setOfferDraft] = useState(EMPTY_OFFER);
  const [syntheticDraft, setSyntheticDraft] = useState(EMPTY_SYNTHETIC_PROGRAM);
  const [offerFeedback, setOfferFeedback] = useState('');
  const [dataFeedback, setDataFeedback] = useState('');
  const [syntheticFeedback, setSyntheticFeedback] = useState('');

  const view = useMemo(
    () =>
      buildUsersDataView({
        actorId: 'player',
        day: currentDay(state),
        market: state.userMarket,
        dataEconomy: state.dataEconomy,
        latestDay: lastUserEconomy,
        latestDataEconomy: lastDataEconomy,
        models: state.models.map((model) => ({
          modelId: model.id,
          label: model.name,
          serving: model.status === 'serving',
        })),
      }),
    [lastDataEconomy, lastUserEconomy, state],
  );

  const resolvedOfferDraft: SubscriptionOfferDraft = {
    ...offerDraft,
    modelId:
      offerDraft.modelId ||
      view.modelOptions.find((model) => model.serving)?.modelId ||
      '',
    dataPolicyId: offerDraft.dataPolicyId || view.dataPolicy.id,
  };
  const resolvedSyntheticDraft: SyntheticProgramDraft = {
    ...syntheticDraft,
    generatorModelId:
      syntheticDraft.generatorModelId || view.generatorOptions[0]?.modelId || '',
  };

  return (
    <div aria-label="Users and data" style={{ display: 'grid', gap: 16 }}>
      <section className="panel">
        <div className="panel-title">USERS &amp; ACTIVITY</div>
        <div className="dim">
          One finite population settles into durable cohorts. User counts are not
          inferred from token demand.
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
            gap: 10,
            marginTop: 12,
          }}
        >
          <div>
            <div className="dim">USERS</div>
            <div className="num">{num(view.totals.users, 0)}</div>
          </div>
          <div>
            <div className="dim">ACTIVE TODAY</div>
            <div className="num">{num(view.totals.activeToday, 0)}</div>
          </div>
          <div>
            <div className="dim">WAU</div>
            <div className="num">{num(view.totals.wau, 0)}</div>
          </div>
          <div>
            <div className="dim">MAU</div>
            <div className="num">{num(view.totals.mau, 0)}</div>
          </div>
          <div>
            <div className="dim">NET TODAY</div>
            <div className={`num ${view.totals.netChange >= 0 ? 'pos' : 'neg'}`}>
              {view.totals.netChange >= 0 ? '+' : ''}
              {num(view.totals.netChange, 0)}
            </div>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-title">SEGMENT LEDGER</div>
        <div className="users-data-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>SEGMENT</th>
                <th className="num">USERS</th>
                <th className="num">UNALLOCATED</th>
                <th className="num">WAU</th>
                <th className="num">MAU</th>
                <th className="num">NET TODAY</th>
              </tr>
            </thead>
            <tbody>
              {view.segments.map((row) => (
                <tr key={row.segmentId}>
                  <th scope="row">{row.segmentId}</th>
                  <td className="num">{num(row.users, 0)}</td>
                  <td className="num">{num(row.unallocatedUsers, 0)}</td>
                  <td className="num">{num(row.wau, 0)}</td>
                  <td className="num">{num(row.mau, 0)}</td>
                  <td className={`num ${row.netChange >= 0 ? 'pos' : 'neg'}`}>
                    {row.netChange >= 0 ? '+' : ''}
                    {num(row.netChange, 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <UserCohortLedger cohorts={view.cohorts} />

      <div className="users-data-grid">
        <SubscriptionOfferForm
          draft={resolvedOfferDraft}
          offers={view.offers}
          models={view.modelOptions}
          feedback={offerFeedback}
          onDraftChange={setOfferDraft}
          onFeedback={setOfferFeedback}
          act={act}
        />
        <DataPolicyControl
          policy={view.dataPolicy}
          onFeedback={setDataFeedback}
          act={act}
        />
      </div>

      <div aria-live="polite" className="dim">
        {dataFeedback}
      </div>
      <CorpusInventory
        corpus={view.corpus}
        onFeedback={setDataFeedback}
        act={act}
      />

      <SyntheticProgramForm
        draft={resolvedSyntheticDraft}
        programs={view.syntheticPrograms}
        generators={view.generatorOptions}
        feedback={syntheticFeedback}
        onDraftChange={setSyntheticDraft}
        onFeedback={setSyntheticFeedback}
        act={act}
      />
    </div>
  );
}
