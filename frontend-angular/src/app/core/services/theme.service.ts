import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

import { AuthService } from './auth.service';

/** The colours of each theme are in `styles/_themes.scss`, under the same id. */
export const THEMES = [
  { id: 'gold', name: 'Black and gold' },
  { id: 'blue', name: 'Royal blue' },
  { id: 'violet', name: 'Violet' },
  { id: 'teal', name: 'Ocean teal' },
  { id: 'plum', name: 'Plum' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

const DEFAULT_THEME: ThemeId = 'gold';

/**
 * The colour theme each user picked. Kept in this browser, per user, so two people
 * sharing a computer each see their own. Signed out, the app shows its own colours.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly root = inject(DOCUMENT).documentElement;
  private readonly current$ = new BehaviorSubject<ThemeId>(DEFAULT_THEME);
  private userId: string | null = null;

  /** Emits the theme now, and again whenever it changes. For colours drawn on a canvas. */
  readonly changes = this.current$.asObservable();

  constructor() {
    inject(AuthService).user.subscribe(user => {
      const switched = !!this.userId && !!user;
      this.userId = user?.userId ?? null;
      // A parent moving between children keeps the theme on screen, unless that child has one.
      this.apply(this.saved() ?? (switched ? this.current : DEFAULT_THEME));
    });
  }

  get current(): ThemeId {
    return this.current$.value;
  }

  select(id: ThemeId): void {
    if (this.userId) localStorage.setItem(this.key, id);
    this.apply(id);
  }

  /** The value of a colour variable right now, e.g. `color('--brand')`. */
  color(variable: string): string {
    return getComputedStyle(this.root.ownerDocument.body).getPropertyValue(variable).trim();
  }

  private get key(): string {
    return `theme.${this.userId}`;
  }

  private saved(): ThemeId | undefined {
    const id = this.userId && localStorage.getItem(this.key);
    return THEMES.find(t => t.id === id)?.id;
  }

  private apply(id: ThemeId): void {
    this.root.setAttribute('data-theme', id);
    if (id !== this.current) this.current$.next(id);
  }
}
