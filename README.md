# Mo's Spoilerz

A full-screen vertical video feed with a separate upload view. Video files live in Supabase Storage; titles and captions live in the Supabase `clips` table. The feed is public. Uploaders use an automatically created anonymous account, so no sign-up form is needed.

## Connect Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. In the Supabase dashboard, open **SQL Editor**, paste in [`supabase/schema.sql`](supabase/schema.sql), and run it. This creates the clips table, public `clips` bucket, and row-level security policies.
3. In **Authentication → Sign In / Providers**, enable **Anonymous Sign-Ins**.
4. Copy the project URL and the public anon/publishable key from **Project Settings → API**.
5. Create `.env.local` in the project root using [.env.example](.env.example) as a template, and fill in the two values:

   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-public-anon-key
   ```

6. Restart the dev server with `npm run dev`.

The anon/publishable key is intended for browser use. Do not put a service-role key in this app. The SQL policies make videos readable by everyone and restrict upload/delete to the anonymous session that owns each clip. Uploaded files are publicly viewable. The app accepts videos up to 50 MB and uses resumable TUS uploads with 6 MB chunks and retries. The feed loads 12 clips at a time using a chronological database index. Project storage quotas still apply.

If you already ran the setup SQL, run [`supabase/schema.sql`](supabase/schema.sql) again to add the feed index; the script recreates policies safely and uses `if not exists` for the index.

## Run locally

```bash
npm run dev
```

## Search engine setup

The app publishes `/sitemap.xml` and `/robots.txt`. Set `NEXT_PUBLIC_SITE_URL` to the canonical public URL before deploying so canonical tags and the sitemap point at your real domain. Metadata is written to avoid story details; visitor uploads may contain spoilers, so the page metadata says so.