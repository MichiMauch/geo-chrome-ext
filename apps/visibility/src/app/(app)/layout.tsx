import type { ReactNode } from 'react';
import { Topbar } from '@/components/topbar';
import { requireUser } from '@/lib/session';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <Topbar user={user} />
      <main className="mx-auto max-w-[1180px] px-5 pt-8 pb-24">{children}</main>
    </>
  );
}
