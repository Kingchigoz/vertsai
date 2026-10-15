/** Join display groups by stable identity; labels are presentation, not identity. */
export function compareFaceGroups<T extends { key?: string; label: string; netMinor: number | null }>(left: readonly T[], right: readonly T[], order?: readonly string[]) {
  const keyOf = (group: T) => group.key ?? group.label;
  const keys = order ?? [...new Set([...left, ...right].map(keyOf))].sort((a, b) => {
    const size = (key: string) => Math.abs(left.find((g) => keyOf(g) === key)?.netMinor ?? 0) + Math.abs(right.find((g) => keyOf(g) === key)?.netMinor ?? 0);
    return size(b) - size(a);
  });
  return keys.map((key) => ({ key, left: left.find((g) => keyOf(g) === key), right: right.find((g) => keyOf(g) === key) }));
}
