import { buildOpeningDecision, buildQuarterDecision } from '../../engine/guidance/decisionAdvisor';
import {
  buildFocusGuide,
  GUIDANCE_FOCUS_OPTIONS,
} from '../../engine/guidance/focusGuide';
import type {
  GuidanceContext,
  NavigationTarget,
} from '../../engine/guidance/types';
import { money } from '../format';
import { useGame } from '../store';

export function CommandBrief({
  onNavigate,
}: {
  onNavigate: (target: NavigationTarget) => void;
}) {
  const state = useGame((store) => store.state);
  const guidanceFocus = useGame((store) => store.guidanceFocus);
  const setGuidanceFocus = useGame((store) => store.setGuidanceFocus);
  const reports = useGame((store) => store.reports);
  const history = useGame((store) => store.history);
  const lastDay = useGame((store) => store.lastDay);
  const latestHistory = history.at(-1);
  const netBurn = latestHistory
    ? latestHistory.burn - latestHistory.revenue
    : 0;
  const runwayQuarters =
    netBurn > 0
      ? Math.max(0, Math.floor(state.company.cash / netBurn))
      : undefined;
  const context: GuidanceContext = {
    focus: guidanceFocus,
    state,
    latestReport: reports.at(-1),
    runwayQuarters,
    marketShare: lastDay?.marketShare,
  };
  const decision = guidanceFocus
    ? buildQuarterDecision(context)
    : buildOpeningDecision(state);
  const guide = guidanceFocus ? buildFocusGuide(context) : undefined;

  return (
    <section className="panel command-brief" aria-label="Command brief">
      <div className="command-brief-header">
        <div>
          <span className="panel-title">COMMAND BRIEF</span>
          <h2>
            {guide ? `${guide.label} guidance` : 'Choose an advisory focus'}
          </h2>
          <p>
            {guide?.summary ??
              'Pick a coaching lens for useful guideposts and suggestions, or make the concrete first move and choose later.'}{' '}
            Switch anytime: this never locks actions or determines your ending.
          </p>
        </div>
        {guide ? (
          <span className="chip pos">
            {guide.observedCount}/{guide.guideposts.length} guideposts observed
          </span>
        ) : (
          <span className="chip">General operations</span>
        )}
      </div>

      <div
        className="strategy-choice-grid"
        aria-label="Advisory guidance focuses"
      >
        {GUIDANCE_FOCUS_OPTIONS.map((option) => (
          <button
            className={`strategy-choice ${guidanceFocus === option.id ? 'strategy-choice-active' : ''}`}
            type="button"
            key={option.id}
            aria-label={`Switch guidance focus to ${option.label}`}
            aria-pressed={guidanceFocus === option.id}
            onClick={() => setGuidanceFocus(option.id)}
          >
            <span>{option.label}</span>
            <small>{option.summary}</small>
          </button>
        ))}
      </div>
      <small className="guidance-flex-note">
        You can combine these approaches. Checks record what your live company
        has already demonstrated.
      </small>

      {guide ? (
        <ol className="strategy-progress">
          {guide.guideposts.map((guidepost, index) => (
            <li
              className={`strategy-step strategy-step-${guidepost.status}`}
              key={guidepost.id}
            >
              <span className="strategy-step-marker">
                {guidepost.status === 'observed' ? '✓' : index + 1}
              </span>
              <span>
                <strong>{guidepost.label}</strong>
                <small>{guidepost.detail}</small>
              </span>
            </li>
          ))}
        </ol>
      ) : null}

      <div className={`decision-card decision-${decision.urgency}`}>
        <div>
          <span className="panel-title">
            {guidanceFocus ? 'SUGGESTED NEXT MOVE' : 'ACCURATE FIRST MOVE'}
          </span>
          <strong>{decision.title}</strong>
          <p>{decision.instruction}</p>
          <div className="decision-signals">
            <span className="chip">cash {money(decision.signals.cash)}</span>
            {decision.signals.runwayQuarters !== undefined ? (
              <span className={`chip ${decision.signals.runwayQuarters <= 2 ? 'neg' : ''}`}>
                runway {decision.signals.runwayQuarters}q
              </span>
            ) : null}
            {decision.signals.benchmarkRank !== undefined ? (
              <span className="chip">benchmark #{decision.signals.benchmarkRank}</span>
            ) : null}
            <span className="chip">training {decision.signals.training}</span>
          </div>
        </div>
        <button
          className="btn btn-primary decision-cta"
          type="button"
          onClick={() => onNavigate(decision.target)}
        >
          {decision.target.label} ▸
        </button>
      </div>
    </section>
  );
}
