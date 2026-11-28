import type { Listing, UserStatus } from './types';

// Maximaal aantal actuele reacties (reactietermijn loopt nog) per soort woning op DAK regio Amsterdam.
// Bron: kennisbank amsterdam.mijndak.nl, "Wat zijn actuele reacties?" (november 2026).
export const DAK_LIMITS: { model: string; label: string; max: number }[] = [
  { model: 'Aanbodmodel', label: 'Sociale huur', max: 2 },
  { model: 'Lotingmodel', label: 'Loting', max: 2 },
  { model: 'Vrije sector', label: 'Vrije sector', max: 4 },
];

export interface DakReactions {
  model: string;
  label: string;
  max: number;
  used: number;
  // Eerstvolgende reactie waarvan de termijn afloopt (dan komt er een plek vrij).
  nextExpiry: string | null;
}

export const isActualDakReaction = (l: Listing, status: UserStatus, now = Date.now()) =>
  l.source_id === 'dak' && status === 'reacted' && !!l.deadline_at && new Date(l.deadline_at).getTime() > now;

export function countDakReactions(items: { listing: Listing; userStatus: UserStatus }[], now = Date.now()): DakReactions[] {
  return DAK_LIMITS.map((limit) => {
    const actual = items.filter(
      (i) => i.listing.allocation_model === limit.model && isActualDakReaction(i.listing, i.userStatus, now),
    );
    const deadlines = actual.map((i) => i.listing.deadline_at!).sort();
    return { ...limit, used: actual.length, nextExpiry: deadlines[0] ?? null };
  });
}

// Waarschuwing voor een DAK-woning waarop je nog niet hebt gereageerd, als die soort vol zit.
export function dakLimitWarning(l: Listing, status: UserStatus, reactions: DakReactions[]): string | null {
  if (l.source_id !== 'dak' || status === 'reacted' || l.status !== 'active') return null;
  const r = reactions.find((x) => x.model === l.allocation_model);
  if (!r || r.used < r.max) return null;
  return `Je hebt al ${r.used} van ${r.max} actuele reacties op ${r.label.toLowerCase()}. Trek op DAK eerst een reactie in om hierop te kunnen reageren.`;
}
