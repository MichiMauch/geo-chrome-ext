'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { trackCompetitor } from '@/app/actions';
import { PlusIcon } from './icons';
import { useToast } from './toast';

/** Puts a name the answers brought up on the list of competitors. */
export function TrackButton({ slug, name, answers }: { slug: string; name: string; answers: number }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-small"
      disabled={pending}
      title={`In ${answers} Antworten genannt. Als Mitbewerber beobachten.`}
      onClick={async () => {
        setPending(true);
        const result = await trackCompetitor(slug, name);
        setPending(false);
        if (!result.ok) return toast(result.error, true);
        toast(`${name} wird ab der nächsten Messung mitgezählt.`);
        router.refresh();
      }}
    >
      <PlusIcon /> {name} <span className="num font-normal text-quiet">{answers}</span>
    </button>
  );
}
