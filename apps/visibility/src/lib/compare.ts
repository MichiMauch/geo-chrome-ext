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
  if (!before) return { kind: 'first', label: 'Erster Lauf', text: 'Es gibt noch keinen früheren Lauf zum Vergleichen.' };
  const reason = comparability(now, before);
  if (reason) {
    return {
      kind: 'incomparable',
      label: 'Nicht vergleichbar',
      text: reason === 'model' ? 'Der Lauf davor wurde mit einem anderen Modell gemessen.' : 'Der Lauf davor hatte andere Fragen.',
    };
  }
  const a = intervalFor(now, 'mentioned');
  const b = intervalFor(before, 'mentioned');
  if (!a || !b) return { kind: 'incomparable', label: 'Nicht vergleichbar', text: 'Einer der beiden Läufe hat keine Antworten.' };
  const change = changeOf(a, b);
  const points = `${change.delta > 0 ? '+' : ''}${change.delta} Punkte`;
  if (!change.clear) return { kind: 'same', label: 'Keine klare Veränderung', text: `${points} gegenüber dem Lauf davor. Das liegt innerhalb dessen, was zwei Läufe desselben Zustands zeigen würden.` };
  return change.delta > 0
    ? { kind: 'up', label: `Gestiegen, ${points}`, text: `${points} gegenüber dem Lauf davor, mehr als die Schwankung zwischen zwei Läufen erklärt.` }
    : { kind: 'down', label: `Gesunken, ${points}`, text: `${points} gegenüber dem Lauf davor, mehr als die Schwankung zwischen zwei Läufen erklärt.` };
}
