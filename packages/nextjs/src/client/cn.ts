// Joins class names; the panel has no conflicting utilities to merge.
export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(' ');
}
