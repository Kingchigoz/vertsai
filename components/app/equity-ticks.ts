/**
 * Which trading days the equity curve labels along its axis, and on which screens.
 *
 * Enough dates to read the span without crowding it. On a laptop and up every regular tick
 * is labelled, with every other one dropped below a laptop once the span is dense. A phone
 * gives the axis about three hundred pixels, where even seven days collide — the first
 * label sits left-aligned against the second's centre — so a phone labels about four days,
 * on the same cadence, and always the last.
 *
 * Pure, so the node test runner can check it.
 */
export function equityDateTicks(count: number): { index: number; onPhone: boolean; belowLaptop: boolean }[] {
  if (count <= 0) return [];
  const last = count - 1;
  /* A regular tick too close to the last day gives way to it. */
  const clearOfLast = (index: number, every: number) => last - index >= Math.max(2, Math.ceil(every / 2));

  const every = Math.max(1, Math.ceil(count / 7));
  const dense = count > 10;
  /* A multiple of the regular cadence, so a phone's labels are always among the ticks. */
  const phoneEvery = every * Math.max(1, Math.ceil(Math.ceil(count / 4) / every));

  const ticks: { index: number; onPhone: boolean; belowLaptop: boolean }[] = [];
  for (let index = 0; index < count; index += 1) {
    const isLast = index === last;
    if (!isLast && !(index % every === 0 && clearOfLast(index, every))) continue;
    ticks.push({
      index,
      onPhone: isLast || (index % phoneEvery === 0 && clearOfLast(index, phoneEvery)),
      belowLaptop: isLast || !(dense && index % 2 === 1),
    });
  }
  return ticks;
}
