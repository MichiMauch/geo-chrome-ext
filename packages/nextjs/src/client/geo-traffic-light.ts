import type { GeoCore } from './use-geo-analysis';

// The editor toolbar shows a traffic light instead of the analyzer's four
// ratings: red, orange, green with the same cut-offs (50 % and 80 %) for the
// total and for each category. Green means there is hardly anything left to
// do. The extension keeps its own four-step rating.
const COLORS = {
  red: '#ef4444',
  orange: '#f97316',
  green: '#22c55e',
} as const;

type Light = keyof typeof COLORS;

function lightFor(share: number): Light {
  if (share >= 0.8) return 'green';
  if (share >= 0.5) return 'orange';
  return 'red';
}

// Existing analyzer labels, so all four languages are covered
const LABEL_KEY: Record<Light, string> = {
  red: 'rating_poor',
  orange: 'rating_moderate',
  green: 'rating_good',
};

export function totalLight(core: GeoCore, score: number, maxScore: number) {
  const light = lightFor(score / maxScore);
  return { color: COLORS[light], label: core.t(LABEL_KEY[light]) };
}

export function categoryColor(score: number, maxScore = 5): string {
  return COLORS[lightFor(score / maxScore)];
}
