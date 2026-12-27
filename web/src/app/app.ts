import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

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
export class App {}
