import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: 'Contact Us — Courtside', description: 'Contact Courtside about feedback, corrections, advertising, or partnerships.' };

export default function ContactPage() {
  const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  return <LegalPage eyebrow="CONTACT US" title="Help make Courtside better" intro="Send feedback, report an incorrect game detail, or ask about advertising and partnerships.">
    <section><h2>General inquiries</h2>{contactEmail ? <p>Email Courtside at <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.</p> : <p>Courtside does not currently publish a general contact address. A dedicated contact method will be added here.</p>}</section>
    <section><h2>Corrections</h2><p>For a schedule, score, broadcast, venue, ranking, or crowd-projection correction, include the teams, game date, and the item that appears incorrect. Live information can change quickly, so a screenshot is helpful.</p></section>
    <section><h2>Advertising</h2><p>{contactEmail ? 'For advertising or sponsorship inquiries, use the email address above. ' : 'Advertising inquiry details will be added with the dedicated contact method. '}Paid placements are labeled and kept separate from the Courtside ranking system.</p></section>
    <section><h2>Third-party promotions</h2><p>The Cleneay Basketball Instagram placement shown on Courtside is an independent advertisement for a third party. It is not owned or operated by Courtside, is not a Courtside contact channel, and does not indicate ownership of or affiliation with this website.</p></section>
  </LegalPage>;
}
