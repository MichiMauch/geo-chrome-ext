'use client';

import { useState } from 'react';

import type { GEOAnalysisResult } from '../core';
import GeoRecommendationItem from './geo-recommendation-item';
import type { GeoCore } from './use-geo-analysis';

const OWNER_RANK: Record<string, number> = { editorial: 0, dev: 1, other: 2 };

export default function GeoRecommendations({
  core,
  result,
}: {
  core: GeoCore;
  result: GEOAnalysisResult;
}) {
  const [showAll, setShowAll] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);

  // What the editor can fix comes first, then what needs a developer; within
  // each group the priority order of the analysis stays
  const ownerRank = (key: string) =>
    OWNER_RANK[core.recommendationMeta(key)?.owner ?? 'other'];
  const recommendations = result.topRecommendations
    .map((key, index) => ({ key, index }))
    .sort((a, b) => ownerRank(a.key) - ownerRank(b.key) || a.index - b.index)
    .map(({ key }) => key);
  if (recommendations.length === 0) return null;
  const hidden = recommendations.length - core.VISIBLE_RECOMMENDATIONS;
  const visible = showAll
    ? recommendations
    : recommendations.slice(0, core.VISIBLE_RECOMMENDATIONS);
  const groups: { owner: string; keys: string[] }[] = [];
  for (const key of visible) {
    const owner = core.recommendationMeta(key)?.owner ?? 'other';
    if (groups.at(-1)?.owner === owner) groups.at(-1)!.keys.push(key);
    else groups.push({ owner, keys: [key] });
  }

  // One recommendation marked at a time; applyHighlights clears the previous
  const toggleHighlight = (key: string) => {
    if (activeKey === key) {
      core.clearHighlights();
      setActiveKey(null);
      return;
    }
    const targets = result.highlightTargets?.[key] ?? [];
    // 'info' marks a place where something is missing, otherwise the
    // severity follows the recommendation priority (as in the extension)
    const severity =
      key === 'no_key_info_upfront'
        ? 'info'
        : core.getRecommendationPriority(key) >= 8
          ? 'high'
          : 'medium';
    core.applyHighlights(targets, severity);
    core.scrollToFirst(targets);
    setActiveKey(key);
  };

  return (
    <section className="geo:space-y-2">
      <h3 className="geo:text-sm geo:font-semibold">
        {core.t('ui_topRecommendations')}
      </h3>
      {groups.map(({ owner, keys }) => (
        <div key={owner} className="geo:space-y-2">
          {owner !== 'other' && (
            <h4 className="geo:pt-1 geo:text-[11px] geo:font-semibold geo:tracking-wide geo:text-neutral-500 geo:uppercase">
              {core.t(`owner_${owner}`)}
            </h4>
          )}
          <ul className="geo:space-y-2">
            {keys.map((key) => (
              <GeoRecommendationItem
                key={key}
                core={core}
                recKey={key}
                targetCount={result.highlightTargets?.[key]?.length ?? 0}
                highlighted={activeKey === key}
                onToggleHighlight={() => toggleHighlight(key)}
              />
            ))}
          </ul>
        </div>
      ))}
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setShowAll((value) => !value)}
          aria-expanded={showAll}
          className="geo:w-full geo:cursor-pointer geo:rounded-md geo:border geo:border-neutral-200 geo:bg-white geo:px-3 geo:py-1.5 geo:text-xs geo:font-medium geo:text-neutral-600 geo:hover:border-neutral-400"
        >
          {showAll
            ? core.t('ui_fewerRecommendations')
            : core.t('ui_moreRecommendations', { count: hidden })}
        </button>
      )}
    </section>
  );
}
