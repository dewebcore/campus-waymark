import { areas, makeEntry, type Area, type Entry, type Profile } from './model.ts';

export type CatalogRecord = {
  id: string; university: string; area: string; title: string; detail: string;
  source: string; status: string; updated_at: string; verification: string;
  faculty: string; department: string; course: string; eligibility: string;
  effective_at: string; expires_at: string; kind: string;
};

export function catalogEntry(record: CatalogRecord): Entry | null {
  if (!areas.includes(record.area as Area) || record.status !== 'Published') return null;
  return makeEntry(record.area as Area, {
    id: record.id, title: record.title, detail: record.detail, source: record.source,
    status: 'Published', category: record.kind || record.area,
    group: record.course || record.department || record.faculty,
    date: record.expires_at || '', catalogId: record.id,
    eligibility: record.eligibility || '', updatedAt: record.updated_at,
    effectiveAt: record.effective_at || '', verification: record.verification || 'Unverified'
  });
}

export function relevantCatalog(records: CatalogRecord[], profile: Profile, today: string): CatalogRecord[] {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return records.filter(r => same(r.university,profile.university) &&
    (!r.faculty || same(r.faculty,profile.faculty)) &&
    (!r.department || same(r.department,profile.department)) &&
    (!r.expires_at || r.expires_at.slice(0,10) >= today) &&
    (!r.effective_at || r.effective_at.slice(0,10) <= today));
}
