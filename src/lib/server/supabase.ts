import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

let serviceClient: SupabaseClient | null = null;

/**
 * Client con service-role: bypassa la RLS. Usato SOLO lato server,
 * dopo aver verificato sessione e permessi del chiamante.
 */
export function db(): SupabaseClient {
  if (!serviceClient) {
    serviceClient = createClient(env.supabaseUrl, env.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return serviceClient;
}

/** Client anon, usato solo per verificare la password degli amministratori. */
export function authClient(): SupabaseClient {
  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
