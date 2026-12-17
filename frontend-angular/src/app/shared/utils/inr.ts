/** "₹4,85,750" — Indian digit grouping, paise only when there are some. */
export function inr(value: number | null | undefined): string {
  const n = value ?? 0;
  const digits = Number.isInteger(n) ? 0 : 2;
  const text = Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${n < 0 ? '−' : ''}₹${text}`;
}

/** "₹5.2L" — for chart axes and tight labels. */
export function inrShort(value: number | null | undefined): string {
  const n = value ?? 0;
  const abs = Math.abs(n);
  const trim = (v: number) => String(Math.round(v * 10) / 10);
  const text =
    abs >= 1e7 ? `${trim(abs / 1e7)}Cr` :
    abs >= 1e5 ? `${trim(abs / 1e5)}L` :
    abs >= 1e3 ? `${trim(abs / 1e3)}K` : trim(abs);
  return `${n < 0 ? '−' : ''}₹${text}`;
}
