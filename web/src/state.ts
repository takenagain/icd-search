import type { OncologyInstall } from './catalogs';
import type { Manifest } from './types';

/** Shared, read-mostly app state. */
export const state: {
  manifest?: Manifest;
  /** The latest attempt to install the site's ICD-O-4 copy. */
  oncology?: Promise<OncologyInstall>;
} = {};

export function whoUrl(id: string): string {
  const base = state.manifest?.browserBase ?? 'https://icd.who.int/browse/2026-01/mms/en';
  return `${base}#${id}`;
}

export function uri(id: string): string {
  const base = state.manifest?.uriBase ?? 'http://id.who.int/icd/release/11/2026-01/mms';
  return `${base}/${id}`;
}
