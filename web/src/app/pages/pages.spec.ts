import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { sameSite } from '../api';
import { ContactsPage } from './contacts';
import { ImportPage, refusal } from './import';
import { ADDRESS_OR_DOMAIN, SuppressionsPage } from './suppressions';

describe('contact finder', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([sameSite])), provideHttpClientTesting()],
    }),
  );

  it('refuses unreadable and oversized files before sending them', () => {
    expect(refusal({ name: 'list.PDF', size: 10 })).toBeNull();
    expect(refusal({ name: 'tool.exe', size: 10 })).toBe('unsupported file type');
    expect(refusal({ name: 'big.csv', size: 11 * 1024 * 1024 })).toBe('larger than 10 MB');
  });

  it('only queues the readable files for upload', () => {
    const page = TestBed.createComponent(ImportPage).componentInstance;
    page.add([new File(['a'], 'a.txt'), new File(['b'], 'b.exe')]);
    expect(page.queue().length).toBe(2);
    expect(page.ready().map((f) => f.name)).toEqual(['a.txt']);
  });

  it('exports the filters, or only the selection when there is one', () => {
    const page = TestBed.createComponent(ContactsPage).componentInstance;
    page.model.set({ q: 'a&b', domain: 'x.example.com', flag: '' });
    expect(page.exportUrl()).toContain('q=a%26b&domain=x.example.com');
    page.toggle('a@x.example.com');
    expect(page.exportUrl()).toBe('/api/export.csv?email=a@x.example.com');
  });

  it('returns to page one and drops the selection when the order changes', () => {
    const page = TestBed.createComponent(ContactsPage).componentInstance;
    page.number.set(3);
    page.toggle('a@x.example.com');
    page.sortBy('files');
    expect(page.number()).toBe(1);
    expect(page.selected().size).toBe(0);
    expect(page.sort()).toEqual({ by: 'files', desc: true });
  });

  it('accepts an address or a domain for the never list', () => {
    for (const good of ['name@example.com', 'example.co.uk']) expect(ADDRESS_OR_DOMAIN.test(good)).toBe(true);
    for (const bad of ['name@', 'nonsense', 'a b@example.com']) expect(ADDRESS_OR_DOMAIN.test(bad)).toBe(false);
    const page = TestBed.createComponent(SuppressionsPage).componentInstance;
    page.model.set({ value: 'nonsense' });
    expect(page.entry().valid()).toBe(false);
    page.model.set({ value: 'example.com' });
    expect(page.entry().valid()).toBe(true);
  });

  it('sends the same-site header with every change', () => {
    TestBed.inject(HttpClient).delete('/api/runs/1').subscribe();
    const request = TestBed.inject(HttpTestingController).expectOne('/api/runs/1');
    expect(request.request.headers.get('X-Requested-With')).toBe('contacts-web');
  });
});
