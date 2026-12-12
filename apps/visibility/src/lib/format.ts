const dateTime = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Zurich' });
const dateOnly = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Zurich' });
const dayMonth = new Intl.DateTimeFormat('de-CH', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Zurich' });

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatDate = (iso: string) => dateOnly.format(new Date(iso));
export const formatDayMonth = (iso: string) => dayMonth.format(new Date(iso));
export const pct = (n: number | null | undefined) => (n === null || n === undefined ? '–' : `${n}\u00a0%`);
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const bareUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

/** "claude-haiku-5-5" → "Claude Haiku 5.5", "gpt-6-luna" → "GPT-6 Luna". */
export function modelName(id: string): string {
  const hit = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(id);
  // "gpt-6.2-sol-2026-11-02" → "GPT-6.2 Sol"
  const gpt = /^gpt-([\d.]+)-([a-z]+)/.exec(id);
  if (gpt) return `GPT-${gpt[1]} ${gpt[2].charAt(0).toUpperCase()}${gpt[2].slice(1)}`;
  if (!hit) return id === 'fake' ? 'Attrappe' : id;
  return `Claude ${hit[1].charAt(0).toUpperCase()}${hit[1].slice(1)} ${hit[2]}.${hit[3]}`;
}
