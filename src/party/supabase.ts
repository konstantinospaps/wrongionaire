import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { PartyError } from './types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

/** False when the app was built without Supabase details. Solo Mode still works. */
export const partyConfigured = Boolean(url && key)

let client: SupabaseClient | null = null

export function getClient(): SupabaseClient {
  if (!url || !key) throw new PartyError('NETWORK', 'Supabase is not configured')
  client ??= createClient(url, key, { auth: { storageKey: 'wrongionaire.guest' } })
  return client
}

/** Signs in as a guest, or picks up the guest session this browser already has. */
export async function ensureGuest(supabase: SupabaseClient): Promise<string> {
  const { data } = await supabase.auth.getSession()
  if (data.session) return data.session.user.id
  const { data: fresh, error } = await supabase.auth.signInAnonymously()
  if (error || !fresh.user) throw new PartyError('NETWORK', error?.message)
  return fresh.user.id
}
