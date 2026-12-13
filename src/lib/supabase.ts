import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseEnabled = Boolean(url && anonKey)
let client: SupabaseClient | null = null

/** Vite replaces the credentials at build time, removing the SDK from demo builds.
 * Create the live client inside its first operation so setup errors follow the usual retry path.
 */
export function getSupabase(): SupabaseClient | null {
  if (!url || !anonKey) return null
  client ??= createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } })
  return client
}
