/**
 * Supabase Public Client Configuration
 *
 * Uses the Supabase publishable key (safe to expose in browser clients).
 * All games under /games/ share this single config for Realtime multiplayer.
 */
export const SUPABASE_URL = 'https://iozrsqvuotgqsftciaua.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_W_VxBJTGgYL4hJbyAhGfpQ_ZZHF2BB8';

// Pinned ESM version of @supabase/supabase-js for deterministic browser loading
export const SUPABASE_JS_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm';
