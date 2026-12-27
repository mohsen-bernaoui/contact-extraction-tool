import { DatePipe } from '@angular/common';
import { HttpEventType, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api, Run } from '../api';

const READABLE = ['pdf', 'xlsx', 'csv', 'txt', 'md', 'json'];
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 20;

/** Why a file would be refused, checked before sending so the answer is immediate. */
export function refusal(file: { name: string; size: number }): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!READABLE.includes(extension)) return 'unsupported file type';
  return file.size > MAX_BYTES ? 'larger than 10 MB' : null;
}

@Component({
  imports: [RouterLink, DatePipe],
  template: `
    <h1>Pull the contacts out of your documents</h1>
    <p class="lead">PDF, Excel, CSV, JSON and text files. They are read on your machine, then deleted.</p>

    <label class="drop" [class.over]="over()" (dragover)="drag($event, true)" (dragleave)="drag($event, false)" (drop)="drop($event)">
      <input type="file" multiple class="sr" [accept]="accept" (change)="pick($event)" />
      <strong>Drop files here</strong>
      <span>or choose them, up to {{ maxFiles }} files of 10 MB each</span>
    </label>

    @if (runs.hasValue() && !runs.value().length && !queue().length) {
      <p>No files at hand? <button type="button" class="quiet" (click)="trySample()" [disabled]="sampling()">{{ sampling() ? 'Reading the samples…' : 'Try it with sample files' }}</button></p>
    }

    @if (queue().length) {
      <ul class="queue">
        @for (item of queue(); track item.file) {
          <li>
            <span>{{ item.file.name }}</span>
            @if (item.problem) {
              <em class="bad">{{ item.problem }}</em>
            }
            <button type="button" class="quiet" (click)="remove(item.file)" [attr.aria-label]="'Remove ' + item.file.name">Remove</button>
          </li>
        }
      </ul>
      <button type="button" (click)="send()" [disabled]="progress() !== null || !ready().length">
        Read {{ ready().length }} {{ ready().length === 1 ? 'file' : 'files' }}
      </button>
    }

    @if (progress() !== null) {
      <p role="status">
        <progress max="100" [value]="progress()" aria-label="Upload"></progress>
        {{ progress()! < 100 ? 'Uploading ' + progress() + '%' : 'Reading…' }}
      </p>
    }
    @if (error()) {
      <p class="note bad" role="alert">{{ error() }}</p>
    }
    @if (result(); as run) {
      <section class="note good" role="status">
        <p>
          <strong>{{ run.found }} {{ run.found === 1 ? 'address' : 'addresses' }}</strong> in {{ run.files_read }}
          {{ run.files_read === 1 ? 'file' : 'files' }}, {{ run.new }} not seen before.
          <a routerLink="/contacts">See contacts</a>
        </p>
        @for (failure of run.failed; track $index) {
          <p class="bad">Skipped {{ failure.file }}: {{ failure.reason }}</p>
        }
      </section>
    }

    @if (runs.error()) {
      <p class="note bad" role="alert">Earlier imports could not be loaded. <button type="button" class="quiet" (click)="runs.reload()">Try again</button></p>
    }

    @if (runs.hasValue() && runs.value().length) {
      <h2>Earlier imports</h2>
      <div class="scroll" tabindex="0" role="region" aria-label="Earlier imports">
        <table>
          <thead>
            <tr><th scope="col">When</th><th scope="col" class="n">Files</th><th scope="col" class="n">Addresses</th><th scope="col" class="n">New</th><th scope="col" class="n">Skipped</th><th scope="col"><span class="sr">Actions</span></th></tr>
          </thead>
          <tbody>
            @for (run of runs.value(); track run.id) {
              <tr>
                <th scope="row">{{ run.created_at + 'Z' | date: 'd MMM, HH:mm' }}</th>
                <td class="n">{{ run.files_read }}</td>
                <td class="n">{{ run.found }}</td>
                <td class="n">{{ run.new }}</td>
                <td class="n">{{ run.failed.length }}</td>
                <td class="n">
                  <button type="button" class="quiet danger" (click)="forget(run)">
                    {{ confirming() === run.id ? 'Confirm delete' : 'Delete' }}
                  </button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class ImportPage {
  private readonly api = inject(Api);
  protected readonly maxFiles = MAX_FILES;
  protected readonly accept = READABLE.map((e) => '.' + e).join(',');

  readonly files = signal<File[]>([]);
  readonly queue = computed(() => this.files().map((file) => ({ file, problem: refusal(file) })));
  readonly ready = computed(() => this.queue().filter((item) => !item.problem).map((item) => item.file));

  protected readonly over = signal(false);
  protected readonly progress = signal<number | null>(null);
  protected readonly result = signal<Run | null>(null);
  protected readonly error = signal('');
  protected readonly confirming = signal<number | null>(null);
  protected readonly runs = httpResource<Run[]>(() => '/api/runs');

  add(files: Iterable<File>) {
    this.result.set(null);
    this.error.set('');
    this.files.update((current) => [...current, ...files].slice(0, MAX_FILES));
  }

  remove(file: File) {
    this.files.update((current) => current.filter((f) => f !== file));
  }

  protected pick(event: Event) {
    const input = event.target as HTMLInputElement;
    this.add(input.files ?? []);
    input.value = '';
  }

  protected drag(event: Event, over: boolean) {
    event.preventDefault();
    this.over.set(over);
  }

  protected drop(event: DragEvent) {
    this.drag(event, false);
    this.add(event.dataTransfer?.files ?? []);
  }

  protected readonly sampling = signal(false);

  protected trySample() {
    if (this.sampling()) return;
    this.sampling.set(true);
    this.error.set('');
    this.api.sample().subscribe({
      next: (run) => {
        this.sampling.set(false);
        this.result.set(run);
        this.runs.reload();
      },
      error: () => {
        this.sampling.set(false);
        this.error.set('The sample files could not be read. Try again.');
      },
    });
  }

  protected send() {
    this.progress.set(0);
    this.api.upload(this.ready()).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress) {
          this.progress.set(Math.round((100 * event.loaded) / (event.total ?? event.loaded)));
        } else if (event.type === HttpEventType.Response) {
          this.result.set(event.body);
          this.files.set([]);
          this.progress.set(null);
          this.runs.reload();
        }
      },
      error: () => {
        this.progress.set(null);
        this.error.set('The files could not be read. Check that the server is running and try again.');
      },
    });
  }

  /** Two presses: the first asks. */
  protected forget(run: Run) {
    if (this.confirming() !== run.id) {
      this.confirming.set(run.id);
      return;
    }
    this.error.set('');
    this.api.deleteRun(run.id).subscribe({
      next: () => this.runs.reload(),
      error: () => this.error.set('The import could not be deleted. Try again.'),
    });
  }
}
