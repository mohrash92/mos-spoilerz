import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const resumableUploadEndpoint = supabaseUrl
  ? (() => {
      const projectUrl = new URL(supabaseUrl);
      const projectRef = projectUrl.hostname.endsWith(".supabase.co")
        ? projectUrl.hostname.slice(0, -".supabase.co".length)
        : null;
      const storageOrigin = projectRef
        ? `${projectUrl.protocol}//${projectRef}.storage.supabase.co`
        : projectUrl.origin;

      return `${storageOrigin}/storage/v1/upload/resumable`;
    })()
  : null;

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;