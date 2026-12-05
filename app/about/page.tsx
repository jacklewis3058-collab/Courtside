import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: 'About Us — Courtside', description: 'Learn how Courtside helps college basketball fans find the best games to watch.' };

export default function AboutPage() {
  return <LegalPage eyebrow="ABOUT COURTSIDE" title="Better answers to “what game should I watch?”" intro="Courtside is an independent college basketball discovery website built to surface quality matchups, close finishes, great crowds, rivalries, and clear viewing information.">
    <section><h2>What Courtside does</h2><p>Courtside organizes the daily Division I men&apos;s basketball schedule and scores games using AP, KenPom and NET rankings when available, expected competitiveness, projected atmosphere, national relevance and verified rivalry context. A verified rivalry adds five points once. During play, a game becomes a nail-biter only in the final seven minutes or overtime when the margin is five points or fewer. If both teams independently qualify through the AP Top 25, KenPom Top 50 or NET Top 50, that nail-biter becomes a temporary 🔥 No. 1 game.</p></section>
    <section><h2>How to read the ratings</h2><p>Watchability and crowd scores are model-generated estimates intended to help fans choose a game. They are not official NCAA, team, venue, or broadcaster ratings. Each game includes context explaining why it ranks where it does.</p></section>
    <section><h2>Data and independence</h2><p>Courtside uses ESPN as a schedule, score, venue, broadcast, and game-information reference. Other clearly identified sources may inform rankings or projections. Courtside is not affiliated with or endorsed by ESPN, the NCAA, Google, any conference, team, venue, or broadcaster.</p></section>
  </LegalPage>;
}
