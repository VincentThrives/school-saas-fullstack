// Small helpers shared by My Students and the student details page, so a
// student gets the same colour, age and birthday text on both.

export type Gender = 'm' | 'f' | 'o' | '';

export const HUES = ['indigo', 'teal', 'orange', 'pink', 'sky', 'violet'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function genderOf(raw: string | undefined): Gender {
  const g = (raw || '').trim().toUpperCase();
  if (!g) return '';
  if (g === 'MALE' || g === 'M' || g === 'BOY') return 'm';
  if (g === 'FEMALE' || g === 'F' || g === 'GIRL') return 'f';
  return 'o';
}

/** "Boy", "Girl", the saved word for anything else, or "—". */
export function genderText(raw: string | undefined): string {
  const g = genderOf(raw);
  return g === 'm' ? 'Boy' : g === 'f' ? 'Girl' : g === 'o' ? cap(raw) : '—';
}

/** "2009-12-15" (or an ISO time) as a local calendar date, so no time zone moves it a day. */
export function parseDate(value: string | undefined): Date | null {
  const m = (value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d.getTime()) ? null : d;
}

/** "15 Dec 2009", or "—". */
export function dayText(d: Date | null): string {
  return d ? `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` : '—';
}

export function ageOn(born: Date): number {
  const t = new Date();
  let age = t.getFullYear() - born.getFullYear();
  if (t.getMonth() < born.getMonth() || (t.getMonth() === born.getMonth() && t.getDate() < born.getDate())) age--;
  return age;
}

/** Days until the next birthday; 0 = today. */
export function daysToBirthday(born: Date): number {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  let next = new Date(t.getFullYear(), born.getMonth(), born.getDate());
  if (next < t) next = new Date(t.getFullYear() + 1, born.getMonth(), born.getDate());
  return Math.round((next.getTime() - t.getTime()) / 86400000);
}

/** "Today", "Tomorrow" or "Thu, 31 Dec" for a birthday this many days away. */
export function birthdayText(daysAway: number): string {
  if (daysAway === 0) return 'Today';
  if (daysAway === 1) return 'Tomorrow';
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + daysAway);
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** The same avatar colour for the same name, everywhere. */
export function hueFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return HUES[h % HUES.length];
}

export function phoneHref(phone: string | undefined): string {
  return 'tel:' + (phone || '').replace(/[^\d+]/g, '');
}

export function cap(text: string | undefined): string {
  const t = (text || '').trim().toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}
