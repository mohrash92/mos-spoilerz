import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Use | Mo's Spoilerz",
  description: "Terms and content rules for Mo's Spoilerz.",
};

export default function TermsOfUse() {
  return (
    <main className="policy-shell">
      <header className="policy-top">
        <Link href="/" className="policy-brand">MO&apos;S <b>SPOILERZ</b></Link>
        <Link href="/" className="policy-back">Back to videos</Link>
      </header>
      <article className="policy-content">
        <p className="section-label">MO&apos;S SPOILERZ / SITE INFORMATION</p>
        <h1>Terms of use<span>.</span></h1>
        <p className="policy-updated">Draft for review · Last updated 18 November 2026</p>
        <div className="policy-alert">This is a starter template, not legal advice. Replace the operator/contact placeholders and have a qualified lawyer review these terms before public launch.</div>

        <h2>About this site</h2>
        <p>Mo&apos;s Spoilerz is an independent, user-generated fan community. It is not affiliated with, endorsed by, or sponsored by Rockstar Games or Take-Two Interactive. Grand Theft Auto, GTA, and related names and marks belong to their respective owners. This site does not claim ownership of those properties.</p>

        <h2>Your account</h2>
        <p>You are responsible for your verified email address, username, password, and activity on your account. Usernames must not impersonate another person or contain abusive material. Keep your password safe and maintain access to your email for account verification and recovery.</p>

        <h2>Content you submit</h2>
        <p>You keep ownership of content you create and upload. By submitting content, you grant <strong>[your legal name or business name]</strong> a non-exclusive, worldwide, royalty-free licence to store, reproduce, technically process, review, and display it only as needed to operate Mo&apos;s Spoilerz. The licence to publicly display a video begins only after approval. It ends when the content is removed, except for copies temporarily retained in provider backups, caches, or where retention is legally required. This licence does not transfer ownership to the site operator.</p>
        <p>You confirm that you have the rights and permissions needed to submit the video, soundtrack, images, and other material in it. Do not upload content that infringes copyright or other rights, is unlawful, contains private information without permission, or violates these terms. The site may reject or remove content and restrict accounts.</p>

        <h2>Review and public visibility</h2>
        <p>Watching the feed and interacting with posts requires a signed-in, email-verified account. Uploads are private while pending review. A moderator may approve or reject a submission. Approved videos, titles, captions, usernames, comments, and like totals are visible to signed-in members and may be copied or shared by them. Videos may contain story spoilers; viewers watch at their own discretion.</p>
        <p>You can withdraw a pending submission in the site. To request removal of an approved video or report a rights concern, contact <strong>[your contact email]</strong>. Include the video URL, the reason for the request, and information showing that you own or represent the relevant rights. The operator should publish a formal copyright-notice process and designated contact before launch.</p>

        <h2>Community activity</h2>
        <p>Do not use bots, scripts, or other methods to manipulate likes, comments, or traffic; spam users; evade moderation; or interfere with the service. Comments are rate-limited and may be removed. CAPTCHA and rate limits reduce abuse but cannot guarantee that every account is human.</p>

        <h2>Payments and availability</h2>
        <p>The current service does not charge users and does not offer creator payouts or earnings. The site is provided on an as-available basis and may change, pause, or remove features. Do not rely on it as permanent storage for your videos.</p>

        <h2>Operator and contact</h2>
        <p>This service is operated by <strong>[your legal name or business name]</strong>. Contact: <strong>[your contact email]</strong>. These draft terms do not yet specify governing law, dispute procedures, or final liability provisions; those need qualified legal review for your launch location.</p>
      </article>
    </main>
  );
}
