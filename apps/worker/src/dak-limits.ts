// Maximaal aantal actuele reacties (reactietermijn loopt nog) per soort woning op DAK regio Amsterdam.
// Bron: kennisbank amsterdam.mijndak.nl, "Wat zijn actuele reacties?" (november 2026).
export const DAK_LIMITS: Record<string, { label: string; max: number }> = {
  Aanbodmodel: { label: 'sociale huur', max: 2 },
  Lotingmodel: { label: 'loting', max: 2 },
  'Vrije sector': { label: 'vrije sector', max: 4 },
};

// "Je actuele DAK-reacties op vrije sector: 3 van 4", plus waarschuwing als het maximum bereikt is.
export function dakReactionLine(model: string | null, counts: Record<string, number> | null | undefined): string | null {
  const limit = model ? DAK_LIMITS[model] : undefined;
  if (!limit || !counts) return null;
  const used = counts[model!] ?? 0;
  const base = `Je actuele DAK-reacties op ${limit.label}: ${used} van ${limit.max}`;
  return used >= limit.max ? `⚠️ ${base}. Trek op DAK eerst een reactie in om hierop te kunnen reageren.` : `📊 ${base}`;
}
