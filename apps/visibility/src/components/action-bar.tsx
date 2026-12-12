import type { ReactNode } from 'react';

/**
 * Where the main action of a page lives: one bar at the bottom of the window,
 * the button on the right, on every page of the way through a brand.
 */
export function ActionBar({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-end gap-2.5 px-5 py-3">
        <span className="mr-auto text-sm text-quiet" aria-live="polite">
          {note}
        </span>
        {children}
      </div>
    </div>
  );
}
