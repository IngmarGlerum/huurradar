import type { Listing, UserStatus } from './types';

// Maximaal aantal actuele reacties (reactietermijn loopt nog) op DAK, per regio.
// Bron: kennisbanken van amsterdam.mijndak.nl en utrecht.mijndak.nl (november/december 2026).
//  - Amsterdam: per soort woning, 2 sociale huur, 2 loting, 4 vrije sector.
//  - Utrecht: 2 reacties tegelijk, alle soorten samen.
interface Limit {
  label: string;
  max: number;
  models: string[] | 'all';
}

export const DAK_RULES: { source: string; region: string; limits: Limit[] }[] = [
  {
    source: 'dak',
    region: 'Amsterdam',
    limits: [
      { label: 'Sociale huur', max: 2, models: ['Aanbodmodel'] },
      { label: 'Loting', max: 2, models: ['Lotingmodel'] },
      { label: 'Vrije sector', max: 4, models: ['Vrije sector'] },
    ],
  },
  { source: 'dak-utrecht', region: 'Utrecht', limits: [{ label: 'Alle woningen', max: 2, models: 'all' }] },
];

export interface DakReactions {
  source: string;
  region: string;
  label: string;
  max: number;
  models: string[] | 'all';
  used: number;
  // Eerstvolgende reactie waarvan de termijn afloopt (dan komt er een plek vrij).
  nextExpiry: string | null;
}

const covers = (models: string[] | 'all', model: string | null) => models === 'all' || (model != null && models.includes(model));

export const isActualDakReaction = (l: Listing, status: UserStatus, now = Date.now()) =>
  status === 'reacted' && !!l.deadline_at && new Date(l.deadline_at).getTime() > now;

// Per regio en per limiet: hoeveel actuele reacties je hebt.
export function countDakReactions(items: { listing: Listing; userStatus: UserStatus }[], now = Date.now()): DakReactions[] {
  return DAK_RULES.flatMap((rule) =>
    rule.limits.map((limit) => {
      const actual = items.filter(
        (i) =>
          i.listing.source_id === rule.source &&
          covers(limit.models, i.listing.allocation_model) &&
          isActualDakReaction(i.listing, i.userStatus, now),
      );
      const deadlines = actual.map((i) => i.listing.deadline_at!).sort();
      return {
        source: rule.source,
        region: rule.region,
        ...limit,
        used: actual.length,
        nextExpiry: deadlines[0] ?? null,
      };
    }),
  );
}

// Waarschuwing voor een DAK-woning waarop je nog niet hebt gereageerd, als de limiet vol zit.
export function dakLimitWarning(l: Listing, status: UserStatus, reactions: DakReactions[]): string | null {
  if (status === 'reacted' || l.status !== 'active') return null;
  const r = reactions.find((x) => x.source === l.source_id && covers(x.models, l.allocation_model));
  if (!r || r.used < r.max) return null;
  const what = r.models === 'all' ? `in de regio ${r.region}` : `op ${r.label.toLowerCase()}`;
  return `Je hebt al ${r.used} van ${r.max} actuele reacties ${what} op DAK. Trek daar eerst een reactie in om hierop te kunnen reageren.`;
}
