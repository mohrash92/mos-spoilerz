# Mo's Spoilerz

A full-screen video feed for verified members, with a private moderation queue. Members submit videos for review; a manually assigned admin account approves them before they appear in the members feed. Approved videos support likes and comments. Videos autoplay muted, with a sound toggle for viewers.

Mo's Spoilerz is an unofficial fan community and is not affiliated with or endorsed by Rockstar Games or Take-Two Interactive.

## Supabase setup

1. Keep `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local` for local work, and add the same public values to Vercel. Never put a Supabase secret/service-role key in the browser or a `NEXT_PUBLIC_` variable.
2. In the Supabase SQL Editor, run [`supabase/schema.sql`](supabase/schema.sql). It migrates existing clips to approved, makes the `clips` bucket private, and installs row-level security, likes, comments, moderation rules, and rate limits. Re-running it is intended to be safe.
3. In **Authentication → Sign In / Providers**, enable Email/password and leave **Confirm email** on. Users sign up with email, username, and password, then must click the verification link before signing in and viewing the feed.
4. Create a Cloudflare Turnstile widget for `localhost` and your deployed domain. Put its **site key** in `.env.local` and Vercel as `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
5. In Supabase **Authentication → Bot and Abuse Protection**, enable CAPTCHA, choose Cloudflare Turnstile, and enter the widget's **secret key** in Supabase. Keep that secret only in Supabase; it must not go in the app's environment variables.
6. In **Authentication → URL Configuration**, set the Site URL to your production site and add `http://localhost:3000/**` plus your Vercel domain (for example `https://your-site.vercel.app/**`) to the Redirect URLs list so verification links return to the app.
7. Restart the local server after changing environment variables. For Vercel, redeploy after adding them.

## Make your account the moderator

Create your account through the app, verify its email, and sign in. Then run this in Supabase SQL Editor, replacing `your_username` with the exact username you registered:

```sql
update public.user_profiles
set role = 'admin'
where username = lower('your_username');
```

Sign out and back in if the review tab does not appear immediately. Admin status is enforced by database policies; hiding the review screen is not the security boundary.

## Review behavior

- New files upload into private Supabase Storage and remain `uploading` until the transfer finishes.
- Completed submissions become `pending`; they are visible to the uploader and admins only.
- Approving changes the status to `approved`; only then is the video readable in the signed-in members feed.
- Rejecting removes the pending database record and video file.
- Likes require a non-anonymous account. Comments are limited to five per account per ten minutes, with duplicate-comment blocking.

Turnstile blocks most automated sign-ups, not every possible bot or abusive person. Monitor the queue and usage, and report/restrict abusive accounts as the audience grows. For a higher-risk public launch, add moderation tools, account recovery, and stronger server-side abuse monitoring.

## Search engine setup

The app publishes `/sitemap.xml` and `/robots.txt`. Set `NEXT_PUBLIC_SITE_URL` to your public canonical domain before deployment. `/privacy` and `/terms` are included in the sitemap.

## Vercel Analytics

The Vercel Analytics component is installed in the root layout. In the Vercel project dashboard, open **Analytics** and enable Web Analytics; collection starts after the next deployment. Review the privacy page and any consent requirements for your audience before enabling it publicly.

## Legal launch checklist

The Privacy Policy and Terms pages are starter drafts, not legal advice. Before launch, replace `[your legal name or business name]` and `[your privacy contact email]` / `[your contact email]`, then have the policies reviewed for your operating location. In particular, review UK GDPR duties, privacy rights requests, copyright/takedown handling, and whether analytics or security-service technologies require consent.

## Run locally

```bash
npm run dev
```