import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormField, form, submit, validate } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';

import { Api, Suppression } from '../api';

export const ADDRESS_OR_DOMAIN = /^(?:[a-z0-9][a-z0-9._%+-]*@)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/i;

@Component({
  imports: [FormField, DatePipe],
  template: `
    <h1>Never list</h1>
    <p class="lead">Addresses and whole domains that are left out of the contacts and the export, now and in later imports. Use it for people who asked not to be contacted.</p>

    <form class="filters" (submit)="add($event)" novalidate>
      <label>Address or domain <input [formField]="entry.value" placeholder="name@example.com or example.com" autocomplete="off"
          [attr.aria-invalid]="entry.value().touched() && entry.value().invalid()" [attr.aria-describedby]="entry.value().touched() && entry.value().invalid() ? 'entry-error' : null" /></label>
      <button type="submit">Add to the list</button>
    </form>
    @if (entry.value().touched() && entry.value().errors().length) {
      <p class="bad" id="entry-error" role="alert">{{ entry.value().errors()[0].message }}</p>
    }

    @if (problem()) {
      <p class="note bad" role="alert">{{ problem() }}</p>
    }

    @if (list.error()) {
      <p class="note bad" role="alert">The list could not be loaded. <button type="button" class="quiet" (click)="list.reload()">Try again</button></p>
    }

    @if (list.hasValue() && list.value().length) {
      <ul class="queue">
        @for (item of list.value(); track item.value) {
          <li>
            <span>{{ item.value }}</span>
            <small>since {{ item.created_at + 'Z' | date: 'd MMM y' }}</small>
            <button type="button" class="quiet" (click)="remove(item.value)" [attr.aria-label]="'Allow again: ' + item.value">Allow again</button>
          </li>
        }
      </ul>
    } @else if (list.hasValue()) {
      <p>The list is empty.</p>
    }
  `,
})
export class SuppressionsPage {
  private readonly api = inject(Api);
  protected readonly list = httpResource<Suppression[]>(() => '/api/suppressions');

  protected readonly problem = signal('');
  readonly model = signal({ value: '' });
  readonly entry = form(this.model, (path) => {
    validate(path.value, ({ value }) =>
      ADDRESS_OR_DOMAIN.test(value().trim())
        ? undefined
        : { kind: 'addressOrDomain', message: 'Enter an email address or a domain such as example.com' },
    );
  });

  protected add(event: Event) {
    event.preventDefault();
    submit(this.entry, async () => {
      this.problem.set('');
      try {
        await firstValueFrom(this.api.suppress(this.model().value.trim()));
        this.entry().reset({ value: '' });
        this.list.reload();
      } catch {
        this.problem.set('It could not be added to the list. Try again.');
      }
      return undefined;
    });
  }

  protected remove(value: string) {
    this.problem.set('');
    this.api.unsuppress(value).subscribe({
      next: () => this.list.reload(),
      error: () => this.problem.set(value + ' is still on the list. Try again.'),
    });
  }
}
