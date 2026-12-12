import { BrandForm, type BrandFormData } from '@/components/brand-form';
import { loadBrand } from '@/lib/load';

export default async function Settings({ params }: { params: Promise<{ slug: string }> }) {
  const { slug, config, runs } = await loadBrand((await params).slug);
  const initial: BrandFormData = {
    name: config.brand.name,
    aliases: (config.brand.aliases ?? []).join(', '),
    domains: (config.brand.domains ?? []).join(', '),
    country: config.country ?? '',
    runs: config.runs,
    recallRuns: config.recallRuns,
    audiences: (config.audiences ?? []).map((a) => ({ name: a.name, description: a.description })),
    prompts: config.prompts.map((p) => ({ text: p.text, topic: p.topic ?? '', source: p.source ?? '', audience: p.audience ?? '' })),
    competitors: config.competitors.map((c) => ({ name: c.name, domains: (c.domains ?? []).join(', '), aliases: (c.aliases ?? []).join(', ') })),
  };
  return (
    <>
      <div className="mb-8 max-w-[75ch]">
        <h2 className="text-xl font-bold">Einrichten</h2>
        <p className="mt-2 text-ink-2">Wer die Marke ist, wen sie erreichen will und welche Fragen diese Leute einem KI-Assistenten stellen. Wichtig: Wenn du die Fragen später änderst, lässt sich die nächste Messung nicht mehr mit den bisherigen vergleichen.</p>
      </div>
      <BrandForm slug={slug} initial={initial} hasRuns={runs.length > 0} />
    </>
  );
}
