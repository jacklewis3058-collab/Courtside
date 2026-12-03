import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: 'Privacy Policy — Courtside', description: 'How Courtside handles information, analytics, advertising, cookies, and privacy choices.' };

export default function PrivacyPage() {
  return <LegalPage eyebrow="PRIVACY POLICY" title="Your privacy on Courtside" intro="This policy explains the information Courtside and its service providers may process when you use the website.">
    <section><h2>Information the website processes</h2><p>Courtside does not currently offer user accounts or directly collect payment information. Our hosting provider may process standard technical information such as IP address, device and browser type, requested pages, timestamps, and security logs so the site can be delivered and protected.</p></section>
    <section><h2>Advertising and cookies</h2><p>When advertising is enabled, Courtside uses Google AdSense. Google and its partners may use cookies, device identifiers, or similar technologies to deliver, measure, and limit advertisements, subject to your choices and applicable law. Ads are disabled in the development version of the site.</p><p>Where required, Courtside uses Google&apos;s certified consent management platform to request and record advertising choices before applicable advertising technology is used. The message provides controls for consenting, rejecting, or managing purposes and vendors.</p></section>
    <section><h2>Third-party content and links</h2><p>The site displays information derived from third-party sports sources and links to broadcasters, Instagram, GRYDL, and other external websites. Those services have their own privacy practices, and Courtside does not control them.</p></section>
    <section><h2>Retention and security</h2><p>Courtside retains information only as reasonably needed to operate, secure, troubleshoot, and improve the service, or to meet legal obligations. No internet service can guarantee absolute security.</p></section>
    <section><h2>Your choices</h2><p>You can use browser controls to delete or block cookies. Where a Google privacy message is shown, use its choices to manage advertising consent. Blocking certain technologies may affect advertising but should not prevent access to the game rankings.</p></section>
    <section><h2>Children</h2><p>Courtside is a general-audience sports information site and is not directed to children under 13. We do not knowingly collect personal information directly from children.</p></section>
    <section><h2>Policy changes and questions</h2><p>We may update this policy when the website or applicable requirements change. The current revision date appears above. Questions can be sent through the method listed on the Contact Us page.</p></section>
  </LegalPage>;
}
