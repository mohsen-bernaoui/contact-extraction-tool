import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', title: 'Import · Contacts', loadComponent: () => import('./pages/import').then((m) => m.ImportPage) },
  { path: 'contacts', title: 'Contacts', loadComponent: () => import('./pages/contacts').then((m) => m.ContactsPage) },
  {
    path: 'suppressed',
    title: 'Never list · Contacts',
    loadComponent: () => import('./pages/suppressions').then((m) => m.SuppressionsPage),
  },
  { path: '**', redirectTo: '' },
];
