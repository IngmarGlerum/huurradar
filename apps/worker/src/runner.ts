import type { Db } from './db.js';
import { fingerprint } from './fingerprint.js';
import { errorMessage, log } from './log.js';
import { sleep } from './sources/common.js';
import { SourceChangedError, type Source } from './types.js';

// Per run per bron zoveel galerijen ophalen, met een pauze ertussen.
const IMAGES_PER_RUN = 3;
const IMAGE_PAUSE_MS = 1_500;

// Haalt de fotogalerij op van woningen die die nog niet hebben. Een fout telt als opgehaald (lege lijst),
// zodat een kapotte detailpagina niet elke run opnieuw wordt geprobeerd.
export async function enrichImages(source: Source, db: Db) {
  if (!source.fetchImages) return;
  const todo = await db.listingsNeedingImages(source.id, IMAGES_PER_RUN);
  for (const [i, l] of todo.entries()) {
    if (i > 0) await sleep(IMAGE_PAUSE_MS);
    let images: string[] = [];
    try {
      images = await source.fetchImages(l.url);
    } catch (e) {
      log.warn('foto\'s ophalen mislukt', { source: source.id, url: l.url, error: errorMessage(e) });
    }
    await db.setListingImages(l.id, images);
  }
  if (todo.length) log.debug('foto\'s opgehaald', { source: source.id, listings: todo.length });
}

export type Alert = (text: string) => Promise<void>;

// Bij deze aantallen opeenvolgende fouten krijgt de beheerder een melding.
const ALERT_AT = new Set([3, 30, 300]);

// Eén run van één bron: ophalen → vingerafdruk vergelijken → zo nodig verwerken.
export async function runSource(source: Source, db: Db, alert: Alert, lastFp: { value: string | null }) {
  const startedAt = new Date();
  try {
    const { items, complete } = await source.fetchAll();
    const fp = fingerprint(items);

    if (fp === lastFp.value) {
      await db.recordRun(source.id, startedAt, true, undefined, items.length);
      log.debug('ongewijzigd', { source: source.id, items: items.length });
      return;
    }

    const result = await db.ingest(source.id, items, fp, complete, startedAt);
    lastFp.value = fp;
    log.info('verwerkt', { source: source.id, items: items.length, ms: Date.now() - startedAt.getTime(), ...result });
  } catch (e) {
    const message = errorMessage(e);
    log.error('run mislukt', { source: source.id, error: message });
    const failures = await db.recordRun(source.id, startedAt, false, message).catch((dbError) => {
      log.error('run vastleggen mislukt', { error: errorMessage(dbError) });
      return 0;
    });
    if (e instanceof SourceChangedError || ALERT_AT.has(failures)) {
      await alert(`⚠️ huurradar: bron ${source.name} faalt (${failures}x achter elkaar)\n${message}`);
    }
  }
}
