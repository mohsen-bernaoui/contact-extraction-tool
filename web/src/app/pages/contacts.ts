import { HttpParams, httpResource } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormField, debounce, form } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';

import { Api, ContactPage, Domain, Stats } from '../api';

type Sort = 'email' | 'domain' | 'files';
const SIZE = 25;

@Component({
  imports: [FormField, RouterLink],
  template: `
    <h1>Contacts</h1>

    @if (stats.hasValue()) {
      <dl class="tiles">
        <div><dt>Addresses</dt><dd>{{ stats.value().contacts }}</dd></div>
        <div><dt>Domains</dt><dd>{{ stats.value().domains }}</dd></div>
        <div><dt>Role addresses</dt><dd>{{ stats.value().role }}</dd></div>
        <div><dt>Free mail</dt><dd>{{ stats.value().free }}</dd></div>
        <div><dt>In several files</dt><dd>{{ stats.value().repeated }}</dd></div>
      </dl>
    }

    <div class="filters" role="search">
      <label>Find <input type="search" placeholder="part of an address" [formField]="filters.q" /></label>
      <label>Domain
        <select [formField]="filters.domain">
          <option value="">All domains</option>
          @for (d of domains.value(); track d.domain) {
            <option [value]="d.domain">{{ d.domain }} ({{ d.contacts }})</option>
          }
        </select>
      </label>
      <label>Kind
        <select [formField]="filters.flag">
          <option value="">Everything</option>
          <option value="company">Company domains</option>
          <option value="free">Free mail</option>
          <option value="role">Role addresses</option>
          <option value="repeated">In several files</option>
        </select>
      </label>
    </div>

    @if (page.error()) {
      <p class="note bad" role="alert">The contacts could not be loaded. <button type="button" class="quiet" (click)="page.reload()">Try again</button></p>
    }

    @if (failed()) {
      <p class="note bad" role="alert">Not every address was added to the never list. Try again.</p>
    }

    @if (shown(); as data) {
      <div class="actions">
        <p role="status">
          {{ data.total }} {{ data.total === 1 ? 'contact' : 'contacts' }}@if (selected().size) {, {{ selected().size }} selected}
        </p>
        @if (selected().size) {
          <button type="button" class="quiet danger" (click)="neverList()">Never list selected</button>
        }
        @if (data.total) {
          <a class="button" [href]="exportUrl()" download>Export {{ selected().size ? 'selected' : 'CSV' }}</a>
        }
      </div>

      @if (data.total) {
        <div class="scroll" tabindex="0" role="region" aria-label="Contacts table">
          <table>
            <thead>
              <tr>
                <th scope="col"><input type="checkbox" aria-label="Select all on this page" [checked]="allSelected()" (change)="toggleAll()" /></th>
                @for (column of columns; track column.key) {
                  <th scope="col" [class.n]="column.key === 'files'" [attr.aria-sort]="sort().by === column.key ? (sort().desc ? 'descending' : 'ascending') : null">
                    <button type="button" class="sort" (click)="sortBy(column.key)">
                      {{ column.label }} <span aria-hidden="true">{{ sort().by === column.key ? (sort().desc ? '↓' : '↑') : '' }}</span>
                    </button>
                  </th>
                }
                <th scope="col">First found in</th>
              </tr>
            </thead>
            <tbody>
              @for (contact of data.items; track contact.email) {
                <tr>
                  <td><input type="checkbox" [aria-label]="'Select ' + contact.email" [checked]="selected().has(contact.email)" (change)="toggle(contact.email)" /></td>
                  <th scope="row">
                    {{ contact.email }}
                    @if (contact.role) { <span class="tag">role</span> }
                    @if (contact.free) { <span class="tag">free mail</span> }
                  </th>
                  <td>{{ contact.domain }}</td>
                  <td class="n">{{ contact.files }}</td>
                  <td>{{ contact.first_file }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <nav class="pager" aria-label="Pages">
          <button type="button" class="quiet" (click)="number.set(number() - 1)" [disabled]="number() === 1">Previous</button>
          <span>Page {{ number() }} of {{ pages() }}</span>
          <button type="button" class="quiet" (click)="number.set(number() + 1)" [disabled]="number() >= pages()">Next</button>
        </nav>
      } @else {
        @if (filtering()) {
          <p>No contact matches these filters. <button type="button" class="quiet" (click)="clearFilters()">Clear filters</button></p>
        } @else {
          <p>No contacts yet. <a routerLink="/">Import files</a></p>
        }
      }
    } @else if (page.isLoading()) {
      <p role="status">Loading contacts…</p>
    }
  `,
})
export class ContactsPage {
  private readonly api = inject(Api);
  protected readonly failed = signal(false);
  protected readonly columns: { key: Sort; label: string }[] = [
    { key: 'email', label: 'Address' },
    { key: 'domain', label: 'Domain' },
    { key: 'files', label: 'Files' },
  ];

  readonly model = signal({ q: '', domain: '', flag: '' });
  readonly filters = form(this.model, (path) => debounce(path.q, 300));
  protected readonly filtering = computed(() => Object.values(this.model()).some(Boolean));

  protected clearFilters() {
    this.model.set({ q: '', domain: '', flag: '' });
  }
  readonly sort = signal<{ by: Sort; desc: boolean }>({ by: 'email', desc: false });

  /** Back to the first page whenever the filters or the order change. */
  readonly number = linkedSignal({ source: () => [this.model(), this.sort()], computation: () => 1 });

  private readonly params = computed(() => {
    const { q, domain, flag } = this.model();
    return new HttpParams({ fromObject: { q, domain, flag } });
  });

  protected readonly page = httpResource<ContactPage>(() => ({
    url: '/api/contacts',
    params: this.params()
      .set('sort', this.sort().by)
      .set('order', this.sort().desc ? 'desc' : 'asc')
      .set('page', this.number())
      .set('size', SIZE),
  }));
  protected readonly stats = httpResource<Stats>(() => '/api/stats');
  protected readonly domains = httpResource<Domain[]>(() => '/api/domains', { defaultValue: [] });

  /** Keeps the current rows on screen while the next ones load. */
  protected readonly shown = linkedSignal<ContactPage | undefined, ContactPage | undefined>({
    source: () => (this.page.hasValue() ? this.page.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly pages = computed(() => Math.max(1, Math.ceil((this.shown()?.total ?? 0) / SIZE)));

  /** A selection belongs to what is on screen, so it empties when that changes. */
  readonly selected = linkedSignal({
    source: () => [this.model(), this.sort(), this.number(), this.shown()],
    computation: () => new Set<string>(),
  });
  protected readonly allSelected = computed(() => {
    const items = this.shown()?.items ?? [];
    return items.length > 0 && items.every((c) => this.selected().has(c.email));
  });

  readonly exportUrl = computed(() => {
    const picked = [...this.selected()];
    const params = picked.length
      ? picked.reduce((all, email) => all.append('email', email), new HttpParams())
      : this.params();
    return `/api/export.csv?${params.toString()}`;
  });

  sortBy(by: Sort) {
    this.sort.update((s) => ({ by, desc: s.by === by ? !s.desc : by === 'files' }));
  }

  toggle(email: string) {
    this.selected.update((current) => {
      const next = new Set(current);
      if (!next.delete(email)) next.add(email);
      return next;
    });
  }

  protected toggleAll() {
    const emails = (this.shown()?.items ?? []).map((c) => c.email);
    this.selected.set(new Set(this.allSelected() ? [] : emails));
  }

  protected neverList() {
    this.failed.set(false);
    const done = () => {
      this.selected.set(new Set());
      // The page shown may no longer exist once its rows are gone.
      this.number.set(1);
      this.page.reload();
      this.stats.reload();
      this.domains.reload();
    };
    forkJoin([...this.selected()].map((email) => this.api.suppress(email))).subscribe({
      next: done,
      error: () => {
        this.failed.set(true);
        done();
      },
    });
  }
}
