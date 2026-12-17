import { Component, Input, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';

export interface DonutSegment {
  label: string;
  value: number;
  /** Any CSS colour, normally one of the `--nv-chart-*` variables. */
  color: string;
}

interface Arc extends DonutSegment {
  dash: string;
  offset: number;
}

const RADIUS = 48;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GAP = 2;

/** Ring chart with a total in the middle. Pointing at a part shows that part instead. */
@Component({
  selector: 'app-donut-chart',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './donut-chart.component.html',
  styleUrl: './donut-chart.component.scss',
})
export class DonutChartComponent implements OnChanges {
  @Input({ required: true }) segments: DonutSegment[] = [];
  @Input() centerValue = '';
  @Input() centerLabel = '';
  @Input() format: (value: number) => string = String;

  arcs: Arc[] = [];
  active: Arc | null = null;
  summary = '';
  readonly radius = RADIUS;

  ngOnChanges(): void {
    const shown = this.segments.filter(s => s.value > 0);
    const total = shown.reduce((sum, s) => sum + s.value, 0);
    const gap = shown.length > 1 ? GAP : 0;
    let start = 0;
    this.active = null;
    this.arcs = shown.map(s => {
      const length = (s.value / total) * CIRCUMFERENCE;
      const drawn = Math.max(length - gap, 1);
      const arc: Arc = { ...s, dash: `${drawn} ${CIRCUMFERENCE - drawn}`, offset: -start };
      start += length;
      return arc;
    });
    this.summary = shown.map(s => `${s.label} ${this.format(s.value)}`).join(', ') || 'No data';
  }
}
