'use client';

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { AlertIcon, CheckIcon } from './icons';

type Toast = { id: number; text: string; bad: boolean };
const Context = createContext<(text: string, bad?: boolean) => void>(() => undefined);

export const useToast = () => useContext(Context);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const show = useCallback((text: string, bad = false) => {
    const id = ++next.current;
    setToasts((list) => [...list.slice(-2), { id, text, bad }]);
    // An error stays long enough to be read.
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), bad ? 9000 : 4000);
  }, []);
  return (
    <Context.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex max-w-xl items-start gap-2.5 rounded-[10px] px-4 py-3 text-sm font-medium text-white shadow-(--shadow-pop) ${t.bad ? 'bg-bad' : 'bg-ink'}`}>
            <span className="mt-0.5 shrink-0">{t.bad ? <AlertIcon /> : <CheckIcon />}</span>
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}
