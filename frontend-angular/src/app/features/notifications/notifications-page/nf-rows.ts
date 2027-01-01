import { SchoolClass } from '../../../core/models';
import { initialsOf, splitSignature } from '../../../core/utils/sender-signature';
import { NT_KINDS, NtKindInfo } from '../student-inbox/student-inbox.component';

/**
 * Helpers for the staff Notifications page and its New message popup:
 * one row per message, who it went to in plain words, and dates.
 * The kinds, their icons and colours are the same as the student inbox.
 */

const KIND_BY_TYPE = new Map<string, NtKindInfo>(NT_KINDS.map((k) => [k.type, k]));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function kindOf(type: string | null | undefined): NtKindInfo {
  return KIND_BY_TYPE.get(type || '') || KIND_BY_TYPE.get('GENERAL')!;
}

/** The order the New message popup lists them in: the usual ones first, as before. */
export const COMPOSE_KINDS: NtKindInfo[] = ['ANNOUNCEMENT', 'EXAM', 'ATTENDANCE', 'HOMEWORK', 'FEE', 'GENERAL', 'ALERT'].map(kindOf);

export const CHANNELS = [
  { value: 'IN_APP', label: 'In-app' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'BOTH', label: 'In-app + Email' },
];

export function channelText(code: string | null | undefined): string {
  return CHANNELS.find((c) => c.value === code)?.label || 'In-app';
}

const ROLE_WORDS: Record<string, string> = {
  TEACHER: 'All teachers',
  STUDENT: 'All students',
  PARENT: 'All parents',
  PRINCIPAL: 'Principals',
  SCHOOL_ADMIN: 'School admins',
};

/** "1st · A", or "1st, all sections". */
export function classText(classes: SchoolClass[], classId?: string | null, sectionId?: string | null): string {
  const c = classes.find((x) => x.classId === classId);
  if (!c) return classId ? 'A class' : '';
  const s = sectionId ? (c.sections || []).find((x: any) => x?.sectionId === sectionId) : null;
  return s ? `${c.name} · ${s.name}` : `${c.name}, all sections`;
}

/** Who a message went to: "Everyone", "All parents", "1st · A", "3 people". In the inbox, "You". */
export function audienceText(n: any, classes: SchoolClass[], myId = ''): string {
  switch (n?.recipientType) {
    case 'ALL': return 'Everyone';
    case 'ROLE': {
      const r = String(n.recipientRole || '');
      return ROLE_WORDS[r] || (r ? 'All ' + r.toLowerCase().replace(/_/g, ' ') + 's' : 'A group');
    }
    case 'CLASS': return classText(classes, n.recipientClassId, n.recipientSectionId) || 'A class';
    case 'INDIVIDUAL': {
      const ids: string[] = n.recipientIds || [];
      if (myId && ids.includes(myId)) return ids.length > 1 ? `You and ${ids.length - 1} more` : 'You';
      return ids.length === 1 ? '1 person' : `${ids.length} people`;
    }
    default: return '';
  }
}

/** One message, worked out once per load. */
export interface NfRow {
  n: any;
  id: string;
  kind: NtKindInfo;
  title: string;
  /** The text without the server's "- Sender" line. */
  text: string;
  /** The text on one line, for the list. */
  preview: string;
  sender: string;
  initials: string;
  to: string;
  at: Date | null;
  /** "9:10 am"; the day is in the group heading. */
  time: string;
  /** "Wed 30 Dec 2026, 9:10 am". */
  full: string;
  channel: string;
  reads: number;
  unread: boolean;
  /** Lower-case words the search box looks in. */
  hay: string;
}

export interface NfDay { key: string; label: string; rows: NfRow[]; }

export function toRow(n: any, classes: SchoolClass[], myId: string, inbox: boolean): NfRow {
  const kind = kindOf(n?.type);
  const { text, sender } = splitSignature(n?.body || '');
  const raw = n?.sentAt || n?.createdAt;
  const at = raw ? new Date(raw) : null;
  const ok = !!at && !isNaN(at.getTime());
  const title = String(n?.title || '').trim() || kind.label;
  const to = audienceText(n, classes, inbox ? myId : '');
  return {
    n,
    id: n?.notificationId || '',
    kind,
    title,
    text,
    preview: text.replace(/^\s*[•*]\s*/gm, '').replace(/\s*\n+\s*/g, ' · '),
    sender,
    initials: initialsOf(sender),
    to,
    at: ok ? at : null,
    time: ok ? timeOf(at!) : '',
    full: ok ? fullOf(at!) : '',
    channel: channelText(n?.channel),
    reads: (n?.readBy || []).length,
    unread: inbox && !!myId && !(n?.readBy || []).includes(myId),
    hay: [title, text, sender, to, kind.label].join(' ').toLowerCase(),
  };
}

/** Rows under Today / Yesterday / Monday / 21 Dec, newest first as the server sends them. */
export function groupByDay(rows: NfRow[], now = new Date()): NfDay[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const out: NfDay[] = [];
  for (const r of rows) {
    const d = r.at ? new Date(r.at) : null;
    if (d) d.setHours(0, 0, 0, 0);
    const key = d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : 'none';
    let g = out[out.length - 1];
    if (!g || g.key !== key) {
      const ago = d ? Math.round((today.getTime() - d.getTime()) / 86_400_000) : -1;
      const label = !d ? 'No date'
        : ago === 0 ? 'Today'
        : ago === 1 ? 'Yesterday'
        : ago > 1 && ago < 7 ? DOW[d.getDay()]
        : `${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() !== today.getFullYear() ? ' ' + d.getFullYear() : ''}`;
      g = { key, label, rows: [] };
      out.push(g);
    }
    g.rows.push(r);
  }
  return out;
}

export function timeOf(at: Date): string {
  return at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export function fullOf(at: Date): string {
  return `${DOW[at.getDay()].slice(0, 3)} ${at.getDate()} ${MON[at.getMonth()]} ${at.getFullYear()}, ${timeOf(at)}`;
}

/** "just now", "12 min ago", "3 h ago", "yesterday", "on 21 Dec". */
export function agoOf(at: Date, now = new Date()): string {
  const mins = Math.floor((now.getTime() - at.getTime()) / 60_000);
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const d = new Date(at); d.setHours(0, 0, 0, 0);
  const days = Math.round((day0.getTime() - d.getTime()) / 86_400_000);
  if (mins < 1) return 'just now';
  if (days === 0 && mins < 60) return `${mins} min ago`;
  if (days === 0) return `${Math.floor(mins / 60)} h ago`;
  if (days === 1) return 'yesterday';
  return `on ${at.getDate()} ${MON[at.getMonth()]}${at.getFullYear() !== now.getFullYear() ? ' ' + at.getFullYear() : ''}`;
}
