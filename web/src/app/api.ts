import { HttpClient, HttpInterceptorFn } from '@angular/common/http';
import { Service, inject } from '@angular/core';

export interface Failure {
  file: string;
  reason: string;
}

export interface Run {
  id: number;
  created_at: string;
  files_read: number;
  found: number;
  new: number;
  failed: Failure[];
}

export interface Contact {
  email: string;
  domain: string;
  files: number;
  first_file: string;
  role: boolean;
  free: boolean;
}

export interface ContactPage {
  total: number;
  items: Contact[];
}

export interface Stats {
  contacts: number;
  domains: number;
  role: number;
  free: number;
  repeated: number;
}

export interface Domain {
  domain: string;
  contacts: number;
}

export interface Suppression {
  value: string;
  created_at: string;
}

/** The API refuses changes without this header, which other websites cannot add. */
export const sameSite: HttpInterceptorFn = (request, next) =>
  next(request.clone({ setHeaders: { 'X-Requested-With': 'contacts-web' } }));

/** Changes. Reading is done with `httpResource` where the data is shown. */
@Service()
export class Api {
  private readonly http = inject(HttpClient);

  upload(files: File[]) {
    const body = new FormData();
    files.forEach((file) => body.append('files', file));
    return this.http.post<Run>('/api/runs', body, { observe: 'events', reportProgress: true });
  }

  sample() {
    return this.http.post<Run>('/api/runs/sample', null);
  }

  deleteRun(id: number) {
    return this.http.delete(`/api/runs/${id}`);
  }

  suppress(value: string) {
    return this.http.post('/api/suppressions', { value });
  }

  unsuppress(value: string) {
    return this.http.delete(`/api/suppressions/${encodeURIComponent(value)}`);
  }
}
