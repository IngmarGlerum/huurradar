import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import vestedaFixture from './fixtures/vesteda-search.json' with { type: 'json' };
import { daytimeNextDelay, splitAddress } from '../src/sources/common.js';
import { createMvgmSource, parseMvgmImages, parseMvgmPage } from '../src/sources/mvgm.js';
import { parseVesteda, parseVestedaImages } from '../src/sources/vesteda.js';

const mvgmHtml = readFileSync(new URL('./fixtures/mvgm-aanbod.html', import.meta.url), 'utf8');

describe('Vesteda', () => {
  it('neemt alleen woningen die te huur zijn (status 1)', () => {
    const items = parseVesteda(vestedaFixture);
    const statuses = vestedaFixture.results.objects.map((o) => o.status);
    expect(items).toHaveLength(statuses.filter((s) => s === 1).length);
    for (const i of items) {
      expect(i.url).toMatch(/^https:\/\/www\.vesteda\.com\/nl\//);
      expect(i.rent_net).toBeGreaterThan(0);
      expect(i.postcode).toMatch(/^\d{4}[A-Z]{2}$/);
      expect(i.landlord).toBe('Vesteda');
    }
  });

  it('markeert middenhuur', () => {
    const json = structuredClone(vestedaFixture);
    for (const o of json.results.objects) o.status = 1;
    const middenhuur = parseVesteda(json).filter((i) => i.label === 'Middenhuur');
    expect(middenhuur.length).toBeGreaterThan(0);
  });

  it('weigert een lege lijst', () => {
    const json = structuredClone(vestedaFixture);
    json.results.objects = [];
    expect(() => parseVesteda(json)).toThrow(/lege lijst/);
  });
});

describe('MVGM', () => {
  it('leest kaarten van een echte pagina', () => {
    const { cards, lastPage } = parseMvgmPage(mvgmHtml);
    expect(cards).toHaveLength(10);
    expect(lastPage).toBe(27);
    const first = cards[0]!;
    expect(first.status).toBe('Te huur');
    expect(first.listing).toMatchObject({
      street: 'Batteryparkstraat',
      house_number: '3',
      postcode: '1031KH',
      city: 'Amsterdam',
      rent_net: 1733,
      area_m2: 68,
      rooms: 2,
      dwelling_type: 'Appartement',
    });
    expect(first.id).toMatch(/^[0-9a-f]{32}$/);
  });

  it('ondiepe check: alleen pagina 1 als daar een bekende woning staat', async () => {
    const calls: string[] = [];
    let t = 0;
    const fakeFetch = (async (url: string | URL) => {
      calls.push(String(url));
      // Eén pagina met de fixture, verder leeg.
      const page = Number(new URL(String(url)).searchParams.get('page'));
      return new Response(page === 1 ? mvgmHtml : mvgmHtml.replace(/card-woning/g, 'x'));
    }) as typeof fetch;
    const source = createMvgmSource(fakeFetch, () => t);
    t = 7 * 60 * 60_000; // eerste run: volledige ronde

    const full = await source.fetchAll();
    expect(full.complete).toBe(true);
    const callsAfterFull = calls.length;

    t += 60_000;
    const shallow = await source.fetchAll();
    expect(shallow.complete).toBe(false);
    expect(calls.length - callsAfterFull).toBe(1);
    expect(shallow.items.length).toBe(full.items.length);
  }, 120_000);
});

describe('common', () => {
  it('splitst adressen', () => {
    expect(splitAddress('Batteryparkstraat 3')).toEqual({ street: 'Batteryparkstraat', houseNumber: '3' });
    expect(splitAddress('Tt. Vasumweg 32 D7')).toEqual({ street: 'Tt. Vasumweg', houseNumber: '32 D7' });
    expect(splitAddress('Geen nummer')).toEqual({ street: 'Geen nummer', houseNumber: null });
  });

  it('checkt overdag elke 3 minuten en \'s nachts elk kwartier', () => {
    expect(daytimeNextDelay(new Date('2026-10-20T10:00:00Z'))).toBeLessThanOrEqual(3 * 60_000 * 1.15);
    expect(daytimeNextDelay(new Date('2026-10-20T01:00:00Z'))).toBeGreaterThanOrEqual(15 * 60_000 * 0.9);
  });
});

import vbtFixture from './fixtures/vbt-search.json' with { type: 'json' };
import { parseVanderLinden } from '../src/sources/vanderlinden.js';
import { parseVbt, parseVbtImages } from '../src/sources/vbt.js';

describe('Van der Linden', () => {
  const html = readFileSync(new URL('./fixtures/vanderlinden-aanbod.html', import.meta.url), 'utf8');

  it('leest beschikbare woningen van een echte pagina', () => {
    const items = parseVanderLinden(html);
    expect(items.length).toBeGreaterThan(50);
    for (const i of items) {
      expect(i.external_id).toMatch(/^\d+$/);
      expect(i.url).toMatch(/^https:\/\/www\.vanderlinden\.nl\/huurwoning\//);
      expect(i.rent_net).toBeGreaterThan(0);
      expect(i.city).toBeTruthy();
      expect(i.street).toBeTruthy();
    }
    expect(items.some((i) => i.label === 'Onder optie')).toBe(false);
  });

  it('weigert een pagina zonder woningen', () => {
    expect(() => parseVanderLinden('<html><body>Onderhoud</body></html>')).toThrow(/geen woningen/);
  });
});

describe('VB&T', () => {
  it('neemt alleen beschikbare woningen en herkent parkeerplaatsen en middenhuur', () => {
    const items = parseVbt(vbtFixture);
    const available = vbtFixture.houses.filter((h) => h.status.name === 'available');
    expect(items).toHaveLength(available.length);
    for (const i of items) {
      expect(i.url).toMatch(/^https:\/\/vbtverhuurmakelaars\.nl\/woning\//);
      expect(i.rent_net).toBeGreaterThan(0);
    }
    expect(items.filter((i) => i.unit_kind === 'Parkeergelegenheid').length).toBe(
      available.filter((h) => h.attributes?.type.category === 'other').length,
    );
    expect(items.some((i) => i.label === 'Middenhuur')).toBe(true);
  });

  it('weigert een lege lijst', () => {
    expect(() => parseVbt({ houses: [] })).toThrow(/lege lijst/);
  });
});

describe('foto\'s', () => {
  const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

  it('neemt de overzichtsfoto mee bij elke bron', () => {
    expect(parseVesteda(vestedaFixture)[0]!.images[0]).toMatch(/^https:\/\/vst-web/);
    expect(parseMvgmPage(mvgmHtml).cards[0]!.listing.images[0]).toMatch(/^https:\/\/[a-d]\.static\.nbo\.nl\/media\//);
    expect(parseVanderLinden(fixture('vanderlinden-aanbod.html'))[0]!.images[0]).toMatch(
      /^https:\/\/www\.vanderlinden\.nl\/media_huur\//,
    );
    const vbt = parseVbt(vbtFixture).find((i) => i.images.length)!;
    expect(vbt.images[0]).toMatch(/^https:\/\/vbtverhuurmakelaars\.nl\/images\/[0-9a-f]{6}-w900-/);
  });

  it('leest de galerij van een echte Vesteda-detailpagina', () => {
    const images = parseVestedaImages(fixture('vesteda-detail.html'));
    expect(images.length).toBeGreaterThan(10);
    expect(new Set(images).size).toBe(images.length);
    expect(images[0]).toContain('width=1080');
    expect(images[0]).not.toContain('&amp;');
  });

  it('leest de galerij van een echte MVGM-detailpagina', () => {
    const images = parseMvgmImages(fixture('mvgm-detail.html'));
    expect(images.length).toBeGreaterThan(5);
    expect(images.every((u) => u.startsWith('https://ikwilhuren.nu/media/'))).toBe(true);
  });

  it('leest de galerij van een echte VB&T-detailpagina, op volgorde', () => {
    const images = parseVbtImages(fixture('vbt-detail.html'));
    expect(images).toHaveLength(6);
    expect(images[0]).toMatch(/\/0_ottho-heldringstraat-3$/);
    expect(images[5]).toMatch(/\/5_ottho-heldringstraat-3$/);
  });
});

import dakUtrechtFixture from './fixtures/dak-utrecht-aanbod.json' with { type: 'json' };
import { createDakSource, DAK_UTRECHT, dakUtrechtNextDelay, parseAanbod } from '../src/sources/dak.js';
import { VESTEDA_UTRECHT, createVestedaSource } from '../src/sources/vesteda.js';

describe('regio Utrecht', () => {
  it('leest een echte DAK-Utrecht-respons met links naar utrecht.mijndak.nl', () => {
    const items = parseAanbod(dakUtrechtFixture, DAK_UTRECHT.base);
    expect(items).toHaveLength(4);
    for (const i of items) expect(i.url).toMatch(/^https:\/\/utrecht\.mijndak\.nl\/HuisDetails\?PublicatieId=\d+$/);
    expect(new Set(items.map((i) => i.allocation_model))).toEqual(new Set(['Aanbodmodel', 'Lotingmodel', 'Vrije sector']));
  });

  it('stuurt het regio-ID van Utrecht mee naar de Utrecht-site', async () => {
    const calls: { url: string; body?: { clientVariables: Record<string, string> } }[] = [];
    const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (String(url).includes('moduleinfo')) return Response.json({ manifest: { versionToken: 'v' } });
      return Response.json(dakUtrechtFixture);
    }) as typeof fetch;
    const source = createDakSource(fakeFetch, DAK_UTRECHT);
    expect(source.id).toBe('dak-utrecht');
    await source.fetchAll();
    expect(calls.every((c) => c.url.startsWith('https://utrecht.mijndak.nl/'))).toBe(true);
    expect(calls[1]!.body!.clientVariables).toMatchObject({ SamenwerkingsverbandId: '1', SamenwerkingsverbandCode: 'UTR' });
  });

  it('checkt DAK Utrecht overdag vaak, want daar komt ook overdag aanbod bij', () => {
    expect(dakUtrechtNextDelay(new Date('2026-12-01T16:00:00Z'))).toBeLessThanOrEqual(3 * 60_000 * 1.15); // 17:00
    expect(dakUtrechtNextDelay(new Date('2026-12-01T23:05:00Z'))).toBeLessThanOrEqual(66_000); // 00:05
  });

  it('Vesteda en MVGM zoeken rond Utrecht', async () => {
    const urls: string[] = [];
    const bodies: { place: string }[] = [];
    const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
      urls.push(String(url));
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      return String(url).includes('vesteda') ? Response.json(vestedaFixture) : new Response(mvgmHtml);
    }) as typeof fetch;
    const v = createVestedaSource(fakeFetch, VESTEDA_UTRECHT);
    expect(v.id).toBe('vesteda-utrecht');
    await v.fetchAll();
    expect(bodies[0]!.place).toBe('Utrecht');
    const m = createMvgmSource(fakeFetch, () => 0, { id: 'mvgm-utrecht', name: 'MVGM Utrecht', city: 'utrecht' });
    await m.fetchAll().catch(() => {});
    expect(urls.some((u) => u.startsWith('https://ikwilhuren.nu/aanbod/utrecht/'))).toBe(true);
  }, 120_000);
});
