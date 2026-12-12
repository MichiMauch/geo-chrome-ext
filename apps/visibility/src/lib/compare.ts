import { changeOf, intervalFor, type VisibilitySnapshot } from '@core/visibility';
import { comparability } from '@core/visibility-client-report';

export interface Change {
  kind: 'up' | 'down' | 'same' | 'incomparable' | 'first';
  /** Short, for a table cell. */
  label: string;
  /** One sentence that says what the label rests on. */
  text: string;
}

/** What changed in the share of answers naming the brand, said only as firmly as the ranges allow. */
export function changeSince(now: VisibilitySnapshot, before: VisibilitySnapshot | null | undefined): Change {
  if (!before) return { kind: 'first', label: 'Erste Messung', text: 'Es gibt noch keine frühere Messung zum Vergleichen.' };
  const reason = comparability(now, before);
  if (reason) {
    return {
      kind: 'incomparable',
      label: 'Nicht vergleichbar',
      text: reason === 'model' ? 'Die Messung davor lief mit einem anderen Assistenten.' : 'Die Messung davor hatte andere Fragen.',
    };
  }
  const a = intervalFor(now, 'mentioned');
  const b = intervalFor(before, 'mentioned');
  if (!a || !b) return { kind: 'incomparable', label: 'Nicht vergleichbar', text: 'Eine der beiden Messungen hat keine Antworten.' };
  const change = changeOf(a, b);
  const points = `${change.delta > 0 ? '+' : ''}${change.delta} Punkte`;
  if (!change.clear) return { kind: 'same', label: 'Keine klare Veränderung', text: `${points} gegenüber der Messung davor. So viel schwanken die Antworten auch ohne echte Veränderung.` };
  return change.delta > 0
    ? { kind: 'up', label: `Gestiegen, ${points}`, text: `${points} gegenüber der Messung davor. Das ist mehr als die übliche Schwankung.` }
    : { kind: 'down', label: `Gesunken, ${points}`, text: `${points} gegenüber der Messung davor. Das ist mehr als die übliche Schwankung.` };
}
