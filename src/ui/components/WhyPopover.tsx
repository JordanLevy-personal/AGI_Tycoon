import { useEffect, useRef } from 'react';
import type { MetricTrace } from '../../engine/types';
import { signed } from '../format';

interface WhyPopoverProps {
  trace: MetricTrace;
  onClose: () => void;
}

function _metricTitle(metric: string): string {
  return metric.replaceAll(':', ' ').replaceAll('-', ' ').toUpperCase();
}

function _valueClass(amount: number): string {
  if (amount > 0) return 'pos';
  if (amount < 0) return 'neg';
  return 'dim';
}

export function WhyPopover({ trace, onClose }: WhyPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!panelRef.current?.contains(event.target as Node)) onClose();
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div className="panel why-popover" ref={panelRef} role="dialog" aria-label={`${trace.metric} breakdown`}>
      <div className="why-popover-header">
        <h2 className="panel-title">{_metricTitle(trace.metric)}</h2>
        <button className="btn icon-button" type="button" onClick={onClose} aria-label="Close breakdown">
          ✕
        </button>
      </div>
      <div className="trace-table">
        {trace.contributions.map((contribution) => (
          <div className="trace-row" key={`${contribution.source}-${contribution.label}`}>
            <span>{contribution.label}</span>
            <span className={`num ${_valueClass(contribution.amount)}`}>{signed(contribution.amount)}</span>
          </div>
        ))}
      </div>
      <div className="trace-footer">
        <span>{signed(trace.before)}</span>
        <span>--&gt;</span>
        <span>{signed(trace.after)}</span>
      </div>
    </div>
  );
}
