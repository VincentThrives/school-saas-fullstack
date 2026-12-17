import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, Input, OnChanges, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { axisTicks, labelStep, watchWidth } from '../chart-utils';

export interface ColumnSeries {
  name: string;
  color: string;
  /** One value per category. Null draws nothing. */
  values: (number | null)[];
}

interface Band {
  label: string;
  /** False when the axis has no room for this label. */
  labelled: boolean;
  x: number;
  width: number;
  bars: { path: string; color: string }[];
  /** Amount above the column. Only when there is a single series and room for it. */
  value: { text: string; y: number } | null;
  rows: { name: string; color: string; value: number | null }[];
}

const MARGIN = { top: 20, right: 4, bottom: 24, left: 46 };
const MAX_BAR = 22;
const BAR_GAP = 2;
const VALUE_MIN_BAND = 42;

/** Grouped columns on one axis, with a tooltip per category. */
@Component({
  selector: 'app-column-chart',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './column-chart.component.html',
  styleUrl: './column-chart.component.scss',
})
export class ColumnChartComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input({ required: true }) categories: string[] = [];
  @Input({ required: true }) series: ColumnSeries[] = [];
  @Input() height = 210;
  @Input() format: (value: number) => string = String;
  @Input() axisFormat: (value: number) => string = String;

  width = 0;
  bands: Band[] = [];
  ticks: { y: number; label: string }[] = [];
  active: Band | null = null;
  readonly margin = MARGIN;

  private stopWatching?: () => void;

  constructor(private host: ElementRef<HTMLElement>, private cdr: ChangeDetectorRef) {}

  ngAfterViewInit(): void {
    this.stopWatching = watchWidth(this.host.nativeElement, width => {
      this.width = width;
      this.layout();
      this.cdr.detectChanges();
    });
  }

  ngOnChanges(): void { this.layout(); }

  ngOnDestroy(): void { this.stopWatching?.(); }

  /** Keeps the tooltip inside the chart near the left and right edges. */
  get tipLeft(): number {
    if (!this.active) return 0;
    const half = 85;
    return Math.min(Math.max(this.active.x + this.active.width / 2, half), Math.max(this.width - half, half));
  }

  private layout(): void {
    this.active = null;
    if (this.width <= MARGIN.left + MARGIN.right || !this.categories.length) {
      this.bands = [];
      return;
    }
    const values = this.series.flatMap(s => s.values).filter((v): v is number => v !== null);
    const ticks = axisTicks(Math.max(0, ...values));
    const top = ticks[ticks.length - 1];
    const plotHeight = this.height - MARGIN.top - MARGIN.bottom;
    const y = (v: number) => MARGIN.top + plotHeight * (1 - v / top);
    this.ticks = ticks.map(t => ({ y: y(t), label: this.axisFormat(t) }));

    const bandWidth = (this.width - MARGIN.left - MARGIN.right) / this.categories.length;
    const count = this.series.length;
    const bar = Math.max(2, Math.min(MAX_BAR, (bandWidth * 0.7 - BAR_GAP * (count - 1)) / count));
    const group = bar * count + BAR_GAP * (count - 1);

    const step = labelStep(this.categories, bandWidth);
    const end = this.categories.length - 1;
    const showValues = count === 1 && bandWidth >= VALUE_MIN_BAND;

    this.bands = this.categories.map((label, i) => {
      const x = MARGIN.left + i * bandWidth;
      const first = x + (bandWidth - group) / 2;
      const only = showValues ? this.series[0].values[i] : null;
      return {
        label, x, width: bandWidth, labelled: (end - i) % step === 0,
        value: only ? { text: this.axisFormat(only), y: y(only) - 6 } : null,
        rows: this.series.map(s => ({ name: s.name, color: s.color, value: s.values[i] ?? null })),
        bars: this.series.flatMap((s, n) => {
          const value = s.values[i];
          if (!value || value < 0) return [];
          return [{ color: s.color, path: columnPath(first + n * (bar + BAR_GAP), y(value), bar, y(0)) }];
        }),
      };
    });
  }
}

/** Column with a rounded top and a square base. */
function columnPath(x: number, y: number, width: number, base: number): string {
  const r = Math.min(4, width / 2, base - y);
  return `M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${base} Z`;
}
