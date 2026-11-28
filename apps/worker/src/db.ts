import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { NormalizedListing } from './types.js';

export interface IngestResult {
  new: number;
  changed: number;
  offline: number;
  closed: number;
}

export interface ClaimedNotification {
  match_id: number;
  user_id: string;
  telegram_chat_id: number | null;
  whatsapp_phone: string | null;
  callmebot_apikey: string | null;
  listing: NormalizedListing & { id: number };
  // Alleen bij DAK-woningen: actuele reacties van de gebruiker per aanbodmodel.
  dak_reactions: Record<string, number> | null;
}

export interface Db {
  lastFingerprint(sourceId: string): Promise<string | null>;
  ingest(sourceId: string, items: NormalizedListing[], fp: string, complete: boolean, startedAt: Date): Promise<IngestResult>;
  recordRun(sourceId: string, startedAt: Date, ok: boolean, error?: string, items?: number): Promise<number>;
  claimNotifications(limit: number): Promise<ClaimedNotification[]>;
  releaseNotifications(matchIds: number[], error: string): Promise<void>;
  linkTelegram(code: string, chatId: number): Promise<boolean>;
  setMatchStatusByChat(chatId: number, listingId: number, status: string): Promise<number>;
  listingsNeedingImages(sourceId: string, limit: number): Promise<{ id: number; url: string }[]>;
  setListingImages(id: number, images: string[]): Promise<void>;
}

export function createDb(url: string, secretKey: string): Db {
  const sb: SupabaseClient = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(`Supabase ${fn}: ${error.message}`);
    return data as T;
  }

  return {
    async lastFingerprint(sourceId) {
      const { data, error } = await sb.from('sources').select('last_fingerprint').eq('id', sourceId).single();
      if (error) throw new Error(`Supabase sources: ${error.message}`);
      return data.last_fingerprint as string | null;
    },
    ingest: (sourceId, items, fp, complete, startedAt) =>
      rpc<IngestResult>('ingest_listings', {
        p_source: sourceId,
        p_items: items,
        p_fingerprint: fp,
        p_complete: complete,
        p_started_at: startedAt.toISOString(),
      }),
    recordRun: (sourceId, startedAt, ok, error, items) =>
      rpc<number>('record_run', {
        p_source: sourceId,
        p_started_at: startedAt.toISOString(),
        p_ok: ok,
        p_error: error ?? null,
        p_items: items ?? null,
      }),
    claimNotifications: (limit) => rpc<ClaimedNotification[]>('claim_notifications', { p_limit: limit }),
    releaseNotifications: async (matchIds, error) => {
      await rpc('release_notification', { p_match_ids: matchIds, p_error: error });
    },
    linkTelegram: (code, chatId) => rpc<boolean>('link_telegram', { p_code: code, p_chat_id: chatId }),
    setMatchStatusByChat: (chatId, listingId, status) =>
      rpc<number>('set_match_status_by_chat', { p_chat_id: chatId, p_listing_id: listingId, p_status: status }),
    listingsNeedingImages: (sourceId, limit) =>
      rpc<{ id: number; url: string }[]>('listings_needing_images', { p_source: sourceId, p_limit: limit }),
    setListingImages: async (id, images) => {
      await rpc('set_listing_images', { p_id: id, p_images: images });
    },
  };
}
