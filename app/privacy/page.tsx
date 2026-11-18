import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy | Mo's Spoilerz",
  description: "Privacy information for Mo's Spoilerz members and visitors.",
};

export default function PrivacyPolicy() {
  return (
    <main className="policy-shell">
      <header className="policy-top">
        <Link href="/" className="policy-brand">MO&apos;S <b>SPOILERZ</b></Link>
        <Link href="/" className="policy-back">Back to videos</Link>
      </header>
      <article className="policy-content">
        <p className="section-label">MO&apos;S SPOILERZ / SITE INFORMATION</p>
        <h1>Privacy policy<span>.</span></h1>
        <p className="policy-updated">Draft for review · Last updated 18 November 2026</p>
        <div className="policy-alert">Before launch, replace the operator/contact placeholders and have this notice reviewed for the countries where you operate. This template is not legal advice.</div>

        <h2>Who operates this site</h2>
        <p>Mo&apos;s Spoilerz is operated by <strong>[your legal name or business name]</strong> (the site operator). For privacy questions or requests, contact <strong>[your privacy contact email]</strong>. Do not launch with these placeholders unfilled.</p>

        <h2>Information used</h2>
        <ul>
          <li><strong>Account:</strong> email, username, and password authentication are handled by Supabase Auth. Email verification is required before sign-in. The operator does not receive or store your password in readable form.</li>
          <li><strong>Submissions:</strong> video files, titles, captions, uploader ID, moderation status, and timestamps are stored in Supabase. New uploads stay private until approved. Approved videos and their titles/captions are visible to signed-in, email-verified members.</li>
          <li><strong>Community activity:</strong> likes and comments are stored with account identifiers and timestamps. Comments and usernames on approved videos are visible to signed-in, email-verified members.</li>
          <li><strong>Security checks:</strong> Cloudflare Turnstile processes signals needed to distinguish people from automated sign-ups and sign-ins. Supabase receives the CAPTCHA verification token.</li>
          <li><strong>Usage analytics:</strong> Vercel Web Analytics is included in the site and, once enabled in the Vercel project, records site usage/page-view metrics. No custom analytics events are configured by this app.</li>
          <li><strong>Technical logs and session storage:</strong> Supabase, Vercel, and Cloudflare may process technical, security, and service data. Supabase Auth stores a login session in your browser so you stay signed in.</li>
        </ul>

        <h2>How information is used</h2>
        <p>Information is used to operate accounts, store and review uploads, publish approved videos, display likes and comments, prevent abuse, secure the service, and understand aggregate site usage. The operator should document the applicable lawful basis for each purpose before launch.</p>

        <h2>Public content and moderation</h2>
        <p>Viewing the feed requires a signed-in, email-verified account. Only approved videos are shown in the member feed. Approved videos, captions, usernames, comments, and like totals are visible to signed-in members. Pending submissions are visible to the uploader and authorized moderators only. Do not upload personal or confidential information.</p>

        <h2>Service providers and location</h2>
        <p>The service uses Supabase for authentication, database, and video storage; Cloudflare for Turnstile; and Vercel for hosting and analytics. The Supabase project is currently configured in the Ireland region. Providers may process technical data in other locations under their terms and transfer mechanisms. Review each provider&apos;s current privacy information and configure your own data-processing arrangements.</p>

        <h2>Retention and requests</h2>
        <p>Pending videos are retained until approved, withdrawn, or rejected. Rejected submissions are deleted by the moderation action. Approved content remains public until the operator removes it. To request access, correction, deletion, or removal of content, contact <strong>[your privacy contact email]</strong>. Account and approved-video removal currently require the operator&apos;s manual action in Supabase.</p>

        <h2>Cookies and similar technologies</h2>
        <p>Supabase Auth uses browser storage to maintain a signed-in session. Turnstile and Vercel Analytics are third-party services. Their behavior and any consent obligations depend on their current implementation and the visitor&apos;s location; assess this before launch and add a consent mechanism if required.</p>

        <h2>Changes</h2>
        <p>This notice may be updated as the service changes. The current version and update date will be posted on this page.</p>
      </article>
    </main>
  );
}
