import { DonutSegment } from '../../../shared/components/charts/donut-chart/donut-chart.component';
import { FeeComponent, FeeStructure } from '../../../core/models';

interface HeadKind {
  /** Name offered as a quick-add suggestion. */
  name: string;
  icon: string;
  match: RegExp;
  /** Fixed chart colour, so a head looks the same for every class. */
  slot?: number;
}

const HEAD_KINDS: HeadKind[] = [
  { name: 'Tuition Fee', icon: 'school', match: /tuition|school fee|academic/i, slot: 1 },
  { name: 'Development Fee', icon: 'domain', match: /develop|building|infra|maintenance/i, slot: 3 },
  { name: 'Transport Fee', icon: 'directions_bus', match: /transport|bus|van/i, slot: 2 },
  { name: 'Activity Fee', icon: 'palette', match: /activit|cultural|event|club/i, slot: 7 },
  { name: 'Exam Fee', icon: 'assignment', match: /exam|assessment|test/i, slot: 5 },
  { name: 'Library Fee', icon: 'local_library', match: /librar/i, slot: 4 },
  { name: 'Lab Fee', icon: 'science', match: /\blab|science/i, slot: 8 },
  { name: 'Sports Fee', icon: 'sports_soccer', match: /sport|games/i, slot: 6 },
  { name: 'Computer Fee', icon: 'computer', match: /computer|smart|digital|\bit\b/i },
  { name: 'Books & Stationery', icon: 'menu_book', match: /book|station/i },
  { name: 'Uniform Fee', icon: 'checkroom', match: /uniform/i },
  { name: 'Admission Fee', icon: 'how_to_reg', match: /admission|registration/i },
];

const COLOR_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8];
const REST_COLOR = 'var(--nv-chart-rest)';

export const SUGGESTED_HEADS = HEAD_KINDS.map(k => k.name);
export const STANDARD_HEADS = SUGGESTED_HEADS.slice(0, 5);

function kindOf(name: string): HeadKind | undefined {
  return HEAD_KINDS.find(k => k.match.test(name));
}

export function headIcon(name: string): string {
  return kindOf(name)?.icon ?? 'payments';
}

/** Known heads keep their own colour; others take the free ones, then grey. */
export function headColors(names: string[]): string[] {
  const used = new Set<number>();
  const slots = names.map(name => {
    const slot = kindOf(name)?.slot;
    if (!slot || used.has(slot)) return null;
    used.add(slot);
    return slot;
  });
  const free = COLOR_SLOTS.filter(s => !used.has(s));
  return slots.map(slot => {
    const chosen = slot ?? free.shift();
    return chosen ? `var(--nv-chart-${chosen})` : REST_COLOR;
  });
}

export interface FeeLine extends DonutSegment { icon: string }

/** Heads ready to draw. A fee saved as one total comes back as a single line. */
export function feeLines(components: FeeComponent[] | undefined, total: number): FeeLine[] {
  const list = components?.length ? components : [{ name: 'School fee', amount: total }];
  const colors = headColors(list.map(c => c.name));
  return list.map((c, i) => ({ label: c.name, value: c.amount, color: colors[i], icon: headIcon(c.name) }));
}

export function sumAmounts(components: { amount?: number | null }[]): number {
  return Math.round(components.reduce((sum, c) => sum + (Number(c.amount) || 0), 0) * 100) / 100;
}

export function hostelText(fee: FeeStructure, format: (value: number) => string): string {
  if (!fee.hostelEnabled) return 'Not offered';
  return fee.hostelGenderSplit
    ? `Boys ${format(fee.hostelBoysAmount || 0)} · Girls ${format(fee.hostelGirlsAmount || 0)}`
    : format(fee.hostelAmount || 0);
}
