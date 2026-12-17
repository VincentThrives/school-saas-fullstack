import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, Input, OnChanges, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { axisTicks, labelStep, watchWidth } from '../chart-utils';

export interface TrendPoint {
  label: string;
  /** Null leaves a gap. */
  value: number | null;
}

interface Dot { x: number; y: number; label: string; value: number }

const MARGIN = { top: 26, right: 26, bottom: 26, left: 48 };

/** Single line over time. The latest point is labelled; the rest show on hover. */
@Component({
  selector: 'app-trend-chart',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './trend-chart.component.html',
  styleUrl: './trend-chart.component.scss',
})
export class TrendChartComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input({ required: true }) points: TrendPoint[] = [];
  @Input() height = 210;
  @Input() format: (value: number) => string = String;
  @Input() axisFormat: (value: number) => string = String;

  width = 0;
  dots: Dot[] = [];
  labels: { x: number; text: string }[] = [];
  ticks: { y: number; label: string }[] = [];
  line = '';
  area = '';
  active: Dot | null = null;
  readonly margin = MARGIN;

  private stopWatching?: () => void;

  constructor(private host: ElementRef<HTMLElement>, private cdr: ChangeDetectorRef) {}

  get last(): Dot | undefined { return this.dots[this.dots.length - 1]; }

  /** Above the latest point, or below it when the line comes down from a higher one. */
  get lastLabelY(): number {
    const falling = this.dots.length > 1 && this.dots[this.dots.length - 2].y < this.last!.y - 4;
    const below = this.last!.y + 24;
    return falling && below < this.height - MARGIN.bottom ? below : this.last!.y - 12;
  }

  get tipLeft(): number {
    const half = 70;
    return Math.min(Math.max(this.active?.x ?? 0, half), Math.max(this.width - half, half));
  }

  ngAfterViewInit(): void {
    this.stopWatching = watchWidth(this.host.nativeElement, width => {
      this.width = width;
      this.layout();
      this.cdr.detectChanges();
    });
  }

  ngOnChanges(): void { this.layout(); }

  ngOnDestroy(): void { this.stopWatching?.(); }

  onMove(event: PointerEvent): void {
    const x = event.clientX - this.host.nativeElement.getBoundingClientRect().left;
    this.active = this.dots.reduce<Dot | null>(
      (best, d) => (!best || Math.abs(d.x - x) < Math.abs(best.x - x) ? d : best), null);
  }

  private layout(): void {
    this.active = null;
    if (this.width <= MARGIN.left + MARGIN.right || !this.points.length) {
      this.dots = [];
      return;
    }
    const ticks = axisTicks(Math.max(0, ...this.points.map(p => p.value ?? 0)), 3);
    const top = ticks[ticks.length - 1];
    const plotWidth = this.width - MARGIN.left - MARGIN.right;
    const plotHeight = this.height - MARGIN.top - MARGIN.bottom;
    const y = (v: number) => MARGIN.top + plotHeight * (1 - v / top);
    const x = (i: number) => MARGIN.left
      + (this.points.length === 1 ? plotWidth / 2 : (i / (this.points.length - 1)) * plotWidth);

    this.ticks = ticks.map(t => ({ y: y(t), label: this.axisFormat(t) }));
    const step = labelStep(this.points.map(p => p.label), plotWidth / Math.max(1, this.points.length - 1));
    const end = this.points.length - 1; // the latest period always keeps its label
    this.labels = this.points.flatMap((p, i) => (end - i) % step ? [] : [{ x: x(i), text: p.label }]);
    this.dots = this.points.flatMap((p, i) =>
      p.value === null ? [] : [{ x: x(i), y: y(p.value), label: p.label, value: p.value }]);

    const path = this.dots.map(d => `${d.x},${d.y}`).join(' L');
    this.line = this.dots.length > 1 ? `M${path}` : '';
    this.area = this.dots.length > 1 ? `M${this.dots[0].x},${y(0)} L${path} L${this.last!.x},${y(0)} Z` : '';
  }
}
