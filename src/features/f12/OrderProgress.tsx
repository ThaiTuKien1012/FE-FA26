import { Check } from 'lucide-react';
import { orderProgress, type ProgressInput } from './orderProgress.model';

export function OrderProgress({ order }: { order: ProgressInput }) {
  const progress = orderProgress(order);

  if (progress.kind !== 'steps') {
    return (
      <p className="f12-progress-status" data-state={progress.kind}>
        {progress.label}
      </p>
    );
  }

  return (
    <ol className="f12-progress" aria-label="Order progress">
      {progress.steps.map((step, index) => (
        <li
          key={step.label}
          data-state={step.state}
          aria-current={step.state === 'current' ? 'step' : undefined}
        >
          <span className="f12-progress-marker" aria-hidden="true">
            {step.state === 'completed' ? <Check size={18} /> : index + 1}
          </span>
          <span>
            {step.label}
            {step.state === 'completed' && <span className="sr-only"> (completed)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
