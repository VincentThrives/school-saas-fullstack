/** Axis ticks from 0 up to a round number at or above `max`. */
export function axisTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / count;
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= rough)!;
  const ticks = [0];
  while (ticks[ticks.length - 1] < max) ticks.push(ticks.length * step);
  return ticks;
}

/** Shows every nth axis label, so labels this long do not run into each other. */
export function labelStep(labels: string[], spacing: number): number {
  const longest = Math.max(0, ...labels.map(l => l.length)) * 7.5 + 8;
  return Math.max(1, Math.ceil(longest / spacing));
}

/** Calls back with the element's width now and whenever it changes. Returns a stop function. */
export function watchWidth(element: HTMLElement, onWidth: (width: number) => void): () => void {
  const observer = new ResizeObserver(entries => onWidth(Math.round(entries[0].contentRect.width)));
  observer.observe(element);
  return () => observer.disconnect();
}
