import { Pipe, PipeTransform } from '@angular/core';
import { inr, inrShort } from '../utils/inr';

@Pipe({ name: 'inr', standalone: true })
export class InrPipe implements PipeTransform {
  transform(value: number | null | undefined, style: 'full' | 'short' = 'full'): string {
    return style === 'short' ? inrShort(value) : inr(value);
  }
}
