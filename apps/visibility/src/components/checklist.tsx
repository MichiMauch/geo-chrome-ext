import type { Item } from '@/lib/progress';
import { CheckIcon } from './icons';
import { ItemAction } from './run-controls';

/** Items of the way to the report: what is done, what is open, and the button for it. */
export function Checklist({ items, slug, runId, evidence }: { items: Item[]; slug: string; runId: string | null; evidence: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((item) => (
        <li key={item.id} className="grid grid-cols-[1.5rem_1fr] items-start gap-x-3 gap-y-2 py-3.5 sm:grid-cols-[1.5rem_1fr_auto]">
          <span className={`mt-0.5 flex size-5 items-center justify-center rounded-full ${item.done ? 'bg-good text-white' : 'border-[1.5px] border-line-strong'}`} aria-hidden="true">
            {item.done && <CheckIcon width={12} height={12} strokeWidth={2.2} />}
          </span>
          <div>
            <p className="font-semibold">
              <span className="sr-only">{item.done ? 'Erledigt: ' : 'Offen: '}</span>
              {item.title}
            </p>
            <p className="help max-w-[70ch]">{item.text}</p>
          </div>
          {!item.done && (
            <div className="col-start-2 sm:col-start-3">
              <ItemAction slug={slug} runId={runId} action={item.action} evidence={evidence} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
