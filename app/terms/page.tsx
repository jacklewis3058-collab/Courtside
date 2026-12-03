import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: 'Terms of Service — Courtside', description: 'Terms governing use of the Courtside college basketball website.' };

export default function TermsPage() {
  return <LegalPage eyebrow="TERMS OF SERVICE" title="Using Courtside" intro="By using Courtside, you agree to these terms. If you do not agree, please do not use the website.">
    <section><h2>Informational service</h2><p>Courtside provides college basketball schedules, scores, viewing information, rankings, projections, and commentary for general informational and entertainment purposes. Information may be delayed, incomplete, or changed by the original source.</p></section>
    <section><h2>Model-generated ratings</h2><p>Watchability, crowd, competitiveness, and live-excitement ratings are provisional model outputs, not promises about a game or venue. They are not betting, investment, or financial advice. Any probability or market information is informational only.</p></section>
    <section><h2>Acceptable use</h2><p>You may use the website for personal, lawful purposes. You may not disrupt the service, bypass access or security controls, scrape it in a way that harms availability, misrepresent Courtside content as official, or use the site to violate another person&apos;s rights.</p></section>
    <section><h2>Third-party services</h2><p>Courtside links to and references third-party services, including sports data sources, broadcasters, advertisers, and social platforms. We do not control their availability, content, offers, or terms. References do not imply affiliation or endorsement.</p></section>
    <section><h2>Intellectual property</h2><p>The Courtside name, visual design, original text, and ranking presentation belong to Courtside or its licensors. Team names, logos, league marks, broadcaster marks, and third-party data belong to their respective owners.</p></section>
    <section><h2>Availability and changes</h2><p>We may correct, change, suspend, or discontinue features without notice. The service is provided on an “as available” basis to the extent permitted by law, without guarantees of uninterrupted operation or complete accuracy.</p></section>
    <section><h2>Questions</h2><p>Questions about these terms can be sent through the Contact Us page.</p></section>
  </LegalPage>;
}
