const whoTerms = 'https://icd.who.int/en/docs/ICD11-license.pdf';

export const catalogs = {
  icf: {
    name: 'ICF',
    title: 'International Classification of Functioning, Disability and Health',
    description: 'Body functions, activities, participation and environmental factors.',
    source: 'https://icd.who.int/browse/releases/icf/en',
    attribution: 'International Classification of Functioning, Disability and Health (ICF), World Health Organization (WHO), 2001.',
    license: 'CC BY-ND 3.0 IGO',
    terms: whoTerms,
  },
  medicines: {
    name: 'Essential Medicines',
    title: 'WHO Essential Medicines List',
    description: 'Generic medicines, formulations and WHO-listed indications.',
    source: 'https://list.essentialmeds.org/',
    attribution: 'WHO electronic Essential Medicines List (eEML), World Health Organization, 2020 (beta version 1.0).',
    license: 'CC BY 3.0 IGO',
    terms: 'https://list.essentialmeds.org/licencing',
  },
  ichi: {
    name: 'ICHI',
    title: 'International Classification of Health Interventions',
    description: 'Diagnostic, surgical, rehabilitation and public health interventions. WHO maintenance snapshot.',
    source: 'https://icd.who.int/dev11/l-ichi/en',
    attribution: 'International Classification of Health Interventions (ICHI), World Health Organization (WHO).',
    license: 'CC BY-ND 3.0 IGO',
    terms: whoTerms,
  },
  icdo: {
    name: 'ICD-O-4',
    title: 'International Classification of Diseases for Oncology, fourth edition',
    description: 'Tumour morphology and topography codes and terms.',
    source: 'https://tumourclassification.iarc.who.int/icd-o-4/',
    attribution: '© International Agency for Research on Cancer (IARC), 2026. International Classification of Diseases for Oncology, fourth edition (ICD-O-4).',
    license: 'IARC terms of use',
    terms: 'https://publications.iarc.who.int/Terms-Of-Use',
  },
} as const;

export type CatalogId = keyof typeof catalogs;
export type DownloadCatalogId = Exclude<CatalogId, 'icdo'>;
/** 'unavailable': this site has no ICD-O-4 copy. 'removed': the user removed it, so it is not installed by itself. */
export type OncologyInstall = 'installed' | 'present' | 'removed' | 'unavailable';
export type SearchSource = CatalogId | 'icd' | 'all';
export const catalogIds = Object.keys(catalogs) as CatalogId[];

export function isCatalogId(id: string): id is CatalogId {
  return Object.hasOwn(catalogs, id);
}

export interface CatalogVersion {
  id: CatalogId;
  release: string;
  entries: number;
  /** Installed without a request from the user. */
  automatic?: boolean;
}

/** What a search covers if the user did not choose. A catalog that arrived by itself does not change it from ICD-11. */
export function defaultSource(installed: CatalogVersion[]): 'icd' | 'all' {
  return installed.some((item) => !item.automatic) ? 'all' : 'icd';
}

export interface DownloadCatalog extends CatalogVersion {
  icdRelease?: string; // absent for ICD-O-4, which has no ICD-11 links
  file: string;
  bytes: number;
  sha256: string;
}

export interface CatalogDocument {
  id: string;
  key: string;
  t: string;
  c?: string;
  k?: 'chapter' | 'block' | 'category' | 'window';
  d?: string;
  pa?: string;
  kids?: string[];
  ix?: string[];
  uri?: string;
  icd?: string[];
  fields?: { label: string; text: string }[];
}

export interface CatalogReference {
  catalog: CatalogId;
  key: string;
  title: string;
  code?: string;
}
