import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, skip } from 'rxjs';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <a class="skip" href="#main" (click)="$event.preventDefault(); main.focus()">Skip to content</a>
    <header>
      <span class="brand">Contact finder</span>
      <nav aria-label="Main">
        <a routerLink="/" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }" ariaCurrentWhenActive="page">Import</a>
        <a routerLink="/contacts" routerLinkActive="on" ariaCurrentWhenActive="page">Contacts</a>
        <a routerLink="/suppressed" routerLinkActive="on" ariaCurrentWhenActive="page">Never list</a>
      </nav>
    </header>
    <main #main id="main" tabindex="-1">
      <router-outlet />
    </main>
  `,
})
export class App {
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');

  constructor() {
    // A screen reader is not told about a new page, so move to it. The first one is left alone.
    inject(Router)
      .events.pipe(filter((e) => e instanceof NavigationEnd), skip(1), takeUntilDestroyed())
      .subscribe(() => this.main().nativeElement.focus());
  }
}
