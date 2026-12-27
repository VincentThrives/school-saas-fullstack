/**
 * The server ends every message it sends with a "- Sender name" line
 * (NotificationService.appendSenderSignature). These helpers split that
 * line off so pages can show the sender on their own and the text clean.
 */
export function splitSignature(body: string): { text: string; sender: string } {
  const lines = (body || '').replace(/\s+$/, '').split(/\r?\n/);
  const last = lines[lines.length - 1] || '';
  const m = /^-\s+(.{1,60})$/.exec(last.trim());
  if (lines.length > 1 && m) return { text: lines.slice(0, -1).join('\n').trim(), sender: niceName(m[1].trim()) };
  if (lines.length === 1 && m) return { text: '', sender: niceName(m[1].trim()) };
  return { text: (body || '').trim(), sender: '' };
}

/** "kan k" → "Kan K". Words that already have capitals are left alone. */
export function niceName(name: string): string {
  return name.split(/\s+/).filter(Boolean)
    .map((w) => (w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}

/** "Kan K" → "KK". */
export function initialsOf(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}
