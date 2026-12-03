import type { Metadata } from 'next';
import { ExternalLink } from 'lucide-react';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: 'Contact Us — Courtside', description: 'Contact Courtside about feedback, corrections, advertising, or partnerships.' };

export default function ContactPage() {
  const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  return <LegalPage eyebrow="CONTACT US" title="Help make Courtside better" intro="Send feedback, report an incorrect game detail, or ask about advertising and partnerships.">
    <section><h2>General inquiries</h2>{contactEmail ? <p>Email us at <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.</p> : <p>Our current public contact channel is <a href="https://www.instagram.com/cleneay_cbb/" target="_blank" rel="noreferrer">@cleneay_cbb on Instagram <ExternalLink size={13} /></a>.</p>}</section>
    <section><h2>Corrections</h2><p>For a schedule, score, broadcast, venue, ranking, or crowd-projection correction, include the teams, game date, and the item that appears incorrect. Live information can change quickly, so a screenshot is helpful.</p></section>
    <section><h2>Advertising</h2><p>For advertising or sponsorship inquiries, use the contact method above. Paid placements are labeled and kept separate from the Courtside ranking system.</p></section>
  </LegalPage>;
}
