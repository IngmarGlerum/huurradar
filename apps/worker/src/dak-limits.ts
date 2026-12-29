// Maximaal aantal actuele reacties (reactietermijn loopt nog) op DAK, per regio.
// Bron: kennisbanken van amsterdam.mijndak.nl en utrecht.mijndak.nl (november/december 2026).
//  - Amsterdam: per soort woning, 2 sociale huur, 2 loting, 4 vrije sector.
//  - Utrecht: 2 reacties tegelijk, alle soorten samen.

export interface DakLimit {
  label: string;
  max: number;
  // Aanbodmodellen die samen tegen dit maximum tellen.
  models: string[] | 'all';
}

export const DAK_RULES: Record<string, { region: string; limits: DakLimit[] }> = {
  dak: {
    region: 'Amsterdam',
    limits: [
      { label: 'sociale huur', max: 2, models: ['Aanbodmodel'] },
      { label: 'loting', max: 2, models: ['Lotingmodel'] },
      { label: 'vrije sector', max: 4, models: ['Vrije sector'] },
    ],
  },
  'dak-utrecht': {
    region: 'Utrecht',
    limits: [{ label: 'alle woningen', max: 2, models: 'all' }],
  },
};

// De limiet die geldt voor een woning van deze bron met dit aanbodmodel.
export function dakLimitFor(sourceId: string, model: string | null): DakLimit | null {
  const rules = DAK_RULES[sourceId];
  if (!rules) return null;
  return rules.limits.find((l) => l.models === 'all' || (model != null && l.models.includes(model))) ?? null;
}

export function usedFor(limit: DakLimit, counts: Record<string, number>): number {
  return Object.entries(counts)
    .filter(([model]) => limit.models === 'all' || limit.models.includes(model))
    .reduce((sum, [, n]) => sum + n, 0);
}

// "Je actuele reacties op DAK Utrecht: 1 van 2", plus waarschuwing als het maximum bereikt is.
export function dakReactionLine(
  sourceId: string | undefined,
  model: string | null,
  counts: Record<string, number> | null | undefined,
): string | null {
  const limit = sourceId ? dakLimitFor(sourceId, model) : null;
  if (!limit || !counts) return null;
  const used = usedFor(limit, counts);
  const what = limit.models === 'all' ? `DAK ${DAK_RULES[sourceId!]!.region}` : `DAK (${limit.label})`;
  const base = `Je actuele reacties op ${what}: ${used} van ${limit.max}`;
  return used >= limit.max ? `⚠️ ${base}. Trek op DAK eerst een reactie in om hierop te kunnen reageren.` : `📊 ${base}`;
}
