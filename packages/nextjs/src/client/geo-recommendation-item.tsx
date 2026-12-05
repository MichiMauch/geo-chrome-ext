'use client';

import { useState } from 'react';
import { CheckIcon, CopyIcon, EyeIcon, EyeOffIcon } from 'lucide-react';

import { cn } from './cn';
import type { GeoCore } from './use-geo-analysis';

const actionClass =
  'geo:inline-flex geo:cursor-pointer geo:items-center geo:gap-1 geo:rounded-md geo:border geo:border-neutral-200 geo:bg-white geo:px-2 geo:py-1 geo:text-[11px] geo:font-medium geo:text-neutral-600 geo:hover:border-neutral-400 geo:hover:text-neutral-800';

export default function GeoRecommendationItem({
  core,
  recKey,
  targetCount,
  highlighted,
  onToggleHighlight,
}: {
  core: GeoCore;
  recKey: string;
  targetCount: number;
  highlighted: boolean;
  onToggleHighlight: () => void;
}) {
  const [snippetOpen, setSnippetOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const meta = core.recommendationMeta(recKey);
  const snippet = core.getFixSnippet(recKey);
  const code = snippet && snippet.type !== 'no-snippet' ? snippet : null;

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked: the snippet stays visible for manual copying
      setSnippetOpen(true);
    }
  };

  return (
    <li
      className={cn(
        'geo:space-y-2 geo:rounded-lg geo:border geo:bg-white geo:p-3 geo:text-sm',
        highlighted ? 'geo:border-amber-400' : 'geo:border-neutral-200'
      )}
    >
      {meta && (
        <div className="geo:flex geo:gap-1.5 geo:text-[11px]">
          <span
            className={cn(
              'geo:rounded geo:px-1.5 geo:py-0.5 geo:font-medium',
              meta.owner === 'editorial'
                ? 'geo:bg-emerald-50 geo:text-emerald-700'
                : 'geo:bg-sky-50 geo:text-sky-700'
            )}
          >
            {core.t(`owner_${meta.owner}`)}
          </span>
        </div>
      )}
      <p className="geo:leading-snug">{core.t(`rec_${recKey}`)}</p>
      {snippet?.type === 'no-snippet' && (
        <p className="geo:text-xs geo:text-neutral-500">{snippet.note}</p>
      )}

      {(targetCount > 0 || code) && (
        <div className="geo:flex geo:flex-wrap geo:gap-1.5">
          {targetCount > 0 && (
            <button
              type="button"
              onClick={onToggleHighlight}
              aria-pressed={highlighted}
              className={actionClass}
            >
              {highlighted ? (
                <EyeOffIcon className="geo:size-3" />
              ) : (
                <EyeIcon className="geo:size-3" />
              )}
              {highlighted
                ? core.t('ui_hideOnPage')
                : `${core.t('ui_showOnPage')} (${targetCount})`}
            </button>
          )}
          {code && (
            <>
              <button
                type="button"
                onClick={() => setSnippetOpen((value) => !value)}
                aria-expanded={snippetOpen}
                className={actionClass}
              >
                {core.t(
                  snippetOpen ? 'snippet_label_hide' : 'snippet_label_show'
                )}
              </button>
              <button type="button" onClick={copy} className={actionClass}>
                {copied ? (
                  <CheckIcon className="geo:size-3" />
                ) : (
                  <CopyIcon className="geo:size-3" />
                )}
                {core.t(copied ? 'snippet_label_copied' : 'snippet_label_copy')}
              </button>
            </>
          )}
        </div>
      )}

      {code && snippetOpen && (
        <div className="geo:overflow-hidden geo:rounded-md geo:border geo:border-neutral-200">
          <div className="geo:flex geo:items-baseline geo:gap-2 geo:bg-neutral-100 geo:px-2 geo:py-1 geo:text-[11px] geo:text-neutral-500">
            <span className="geo:font-mono geo:font-semibold">
              {core.getSnippetLanguageLabel(code.language)}
            </span>
            <span>{code.note}</span>
          </div>
          <pre className="geo:max-h-64 geo:overflow-auto geo:bg-neutral-900 geo:p-2 geo:text-[11px] geo:leading-relaxed geo:text-neutral-100">
            <code>{code.code}</code>
          </pre>
        </div>
      )}
    </li>
  );
}
