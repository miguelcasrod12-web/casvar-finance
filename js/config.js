import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

/**
 * =========================================================================
 * CONFIG SUPABASE
 * =========================================================================
 */
export const DEFAULT_SUPABASE_URL = 'https://gsikokcmpbsbndrbsczj.supabase.co';
export const DEFAULT_SUPABASE_KEY = 'sb_publishable_4hOpeBG3wanUT0ViqBunjQ_FC20Kbj3';
export const LOCAL_KEY = 'presupuesto_pareja_v1';
export const CLOUD_STATE_ID = 'main';
export const SCHEMA_VERSION = 1;

export function getSupabaseConfig() {
  const params = new URLSearchParams(location.search);
  if (params.get('local') === '1') return null;
  const url = localStorage.getItem('supabase_url') || DEFAULT_SUPABASE_URL;
  const key = localStorage.getItem('supabase_publishable_key') || DEFAULT_SUPABASE_KEY;
  if (!url || !key || key.length < 30 || key.includes('PEGA_AQUI')) return null;
  return { url, key };
}

export const isAdminMode = () => new URLSearchParams(location.search).get('admin') === '1';

let supabaseClient = null;
export function getSupabaseClient(config) {
  if (!supabaseClient) {
    supabaseClient = createClient(config.url, config.key);
  }
  return supabaseClient;
}

