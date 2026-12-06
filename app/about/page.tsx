import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: 'About Us — Courtside', description: 'Learn how Courtside helps college basketball fans find the best games to watch.' };

export default function AboutPage() {
  return <LegalPage eyebrow="ABOUT COURTSIDE" title="Better answers to “what game should I watch?”" intro="Courtside is an independent college basketball discovery website built to surface quality matchups, close finishes, great crowds, rivalries, and clear viewing information.">
    <section><h2>What Courtside does</h2><p>Courtside organizes the daily Division I men&apos;s basketball schedule and scores games using the AP poll, ESPN BPI, NET rankings when available, Courtside Power, recent form, betting lines, ESPN projections, expected competitiveness, projected atmosphere, national relevance and verified rivalry context. Missing inputs remain unavailable instead of being invented. A verified rivalry adds five points once. During play, a game becomes a nail-biter only in the final seven minutes or overtime when the margin is five points or fewer. If both teams independently qualify through the AP Top 25, ESPN BPI Top 50, NET Top 50 or Courtside Power Top 50, that nail-biter becomes a temporary 🔥 No. 1 game.</p></section>
    <section><h2>How to read the ratings</h2><p>Watchability and crowd scores are model-generated estimates intended to help fans choose a game. A strong matchup does not automatically collapse when it becomes a blowout: it falls materially only when a similarly rated live game is delivering a clearly better contest. Each game page separates the base Watchability score, verified rivalry bonus, live competitiveness, temporary fire override and final placement so the ranking remains understandable.</p></section>
    <section><h2>Data and independence</h2><p>Courtside uses ESPN as a schedule, score, venue, broadcast, and game-information reference. Other clearly identified sources may inform rankings or projections. Courtside is not affiliated with or endorsed by ESPN, the NCAA, Google, any conference, team, venue, or broadcaster.</p></section>
  </LegalPage>;
}
