import { NextRequest, NextResponse } from 'next/server';
import { loadEspnProbability } from '@/lib/espn-probability';
import { netReleaseIsCurrent } from '@/lib/net-freshness';
import { matchupQualityGuardrail, matchupQualityIndex, matchupRatingCloseness, normalizeTeamName, ratingLabel, type TeamRating } from '@/lib/team-quality';

const NCAA_DATA = 'https://ncaa-api.henrygd.me/rankings/basketball-men/d1/ncaa-mens-basketball-net-rankings';
const KENPOM_API = 'https://kenpom.com/api.php';

type EspnCompetitor = {
  homeAway: 'home' | 'away';
  score?: string;
  records?: Array<{ type: string; summary: string }>;
  curatedRank?: { current?: number };
  team: {
    id: string;
    shortDisplayName: string;
    abbreviation: string;
    color?: string;
    logo?: string;
    isActive?: boolean;
  };
};

const rivalryLevels: Record<string, number> = {
  'duke|north carolina': 5,
  'kentucky|louisville': 4,
  'cincinnati|xavier': 4,
  'indiana|purdue': 4,
  'alabama|auburn': 4,
  'arizona|arizona state': 3,
  'kansas|kansas state': 3,
  'michigan|michigan state': 3,
  'minnesota|wisconsin': 3,
  "gonzaga|saint mary's": 3,
  'richmond|vcu': 3,
  'byu|utah': 3,
  'ucla|usc': 3,
  'texas|texas a&m': 3,
  'dayton|vcu': 2,
  'indiana|kentucky': 3,
  'georgia|georgia tech': 3,
};

// Rivalry is a limited context score, not a substitute for basketball quality. Only an
// iconic 5/5 rivalry gets a large enough lift to materially change the order.
const rivalryPoints: Record<number, number> = { 5: 8, 4: 5, 3: 3, 2: 1, 1: 0 };

// Early-season records are noisy, so established team strength keeps proven
// high-level programs and excellent mid-majors from being treated as generic.
// These baselines will eventually be replaced by the rolling efficiency feed.
const programQuality: Record<string, number> = {
  "saint mary's": 0.9,
  'saint louis': 0.78,
  'vcu': 0.8,
  'santa clara': 0.74,
  'wisconsin': 0.86,
  'seton hall': 0.73,
  'dayton': 0.79,
  'gonzaga': 0.94,
  'drake': 0.76,
  'marquette': 0.88,
  'creighton': 0.86,
  'houston': 0.96,
  'kansas': 0.96,
  'duke': 0.97,
  'north carolina': 0.93,
  'iowa state': 0.92,
  'florida': 0.93,
  'auburn': 0.92,
  'purdue': 0.94,
  'uconn': 0.95,
  'michigan': 0.92,
  'villanova': 0.87,
  'kentucky': 0.94,
  'indiana': 0.85,
  'iowa': 0.8,
  'xavier': 0.85,
  'oklahoma st': 0.78,
  'minnesota': 0.76,
  'rhode island': 0.74,
  'liberty': 0.81,
  'utah': 0.77,
  'georgia': 0.78,
  'georgia tech': 0.73,
  'northwestern': 0.8,
  'virginia tech': 0.78,
  'uab': 0.79,
  's illinois': 0.58,
  'ut martin': 0.5,
};

// Atmosphere baselines measure intensity rather than building size. A small,
// packed arena can therefore rate above a larger building with empty seats.
const homeAtmosphere: Record<string, number> = {
  "saint mary's": 82,
  'villanova': 89,
  'michigan': 88,
  'wisconsin': 92,
  'kansas': 93,
  'duke': 94,
  'north carolina': 90,
  'iowa state': 95,
  'purdue': 94,
  'indiana': 92,
  'kentucky': 91,
  'gonzaga': 92,
  'dayton': 93,
  'vcu': 88,
  'houston': 87,
  'auburn': 91,
  'creighton': 88,
  'marquette': 87,
  'xavier': 89,
};

const venueAtmosphereAdjustment: Record<string, number> = {
  // Villanova's NBA arena draws more people but is less concentrated than the Pavilion.
  'xfinity mobile arena': -12,
};

// Basketball capacities are venue-specific and intentionally separate from
// atmosphere. Small arenas can score exceptionally well when they are full.
const venueCapacity: Record<string, number> = {
  'cameron indoor stadium': 9314,
  'allen fieldhouse': 15300,
  'dean e. smith center': 21750,
  'hilton coliseum': 14267,
  'mackey arena': 14876,
  'simon skjodt assembly hall': 17222,
  'rupp arena at central bank center': 20545,
  'mccarthey athletic center': 6000,
  'ud arena': 13409,
  'finneran pavilion': 6501,
  'chi health center omaha': 18320,
  'fiserv forum': 17341,
  'fertitta center': 7035,
  'neville arena': 9121,
  'kohl center': 17287,
  'watsco center': 7972,
  'breslin center': 14759,
  'purcell pavilion': 9149,
  'john paul jones arena': 14593,
  'gallagher-iba arena': 13611,
  'qubein center': 4500,
  'pinnacle bank arena': 15333,
  'jon m. huntsman center': 15000,
  'ocean bank convocation center': 5000,
  'gervin gameabove center': 8824,
  'galen center': 10258,
};

const clamp = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(maximum, value));
const winPct = (summary: string) => {
  const [wins, losses] = summary.split('-').map(Number);
  return Number.isFinite(wins) && Number.isFinite(losses) && wins + losses > 0 ? wins / (wins + losses) : 0.5;
};
const pairKey = (a: string, b: string) => [a.toLowerCase(), b.toLowerCase()].sort().join('|');

type AttendanceProfile = { average: number; peak: number; samples: number };
type AttendanceCacheEntry = { expiresAt: number; profiles?: Map<string, AttendanceProfile>; pending?: Promise<Map<string, AttendanceProfile>> };
const attendanceCache = new Map<string, AttendanceCacheEntry>();

async function loadRecentAttendance(date: string) {
  const cached = attendanceCache.get(date);
  if (cached?.profiles && cached.expiresAt > Date.now()) return cached.profiles;
  if (cached?.pending) return cached.pending;

  const pending = (async () => {
  const teamVenueSamples = new Map<string, number[]>();
  const selectedDate = new Date(`${date}T12:00:00Z`);
  const dates = Array.from({ length: 7 }, (_, index) => {
    const prior = new Date(selectedDate);
    prior.setUTCDate(prior.getUTCDate() - index - 1);
    return prior.toISOString().slice(0, 10).replaceAll('-', '');
  });

  await Promise.all(dates.map(async (espnDate) => {
    try {
      const response = await fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=${espnDate}&limit=500&groups=50`, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return;
      const payload: any = await response.json();
      for (const event of payload.events ?? []) {
        const competition = event.competitions?.[0];
        const attendance = Number(competition?.attendance);
        if (!competition || competition.neutralSite || event.status?.type?.state !== 'post' || !Number.isFinite(attendance) || attendance <= 0) continue;
        const home = (competition.competitors ?? []).find((team: EspnCompetitor) => team.homeAway === 'home');
        const venue = String(competition.venue?.fullName ?? '').toLowerCase();
        if (!home?.team?.shortDisplayName || !venue) continue;
        const key = `${normalizeTeamName(home.team.shortDisplayName)}|${venue}`;
        teamVenueSamples.set(key, [...(teamVenueSamples.get(key) ?? []), attendance]);
      }
    } catch {}
  }));

  const profiles = new Map<string, AttendanceProfile>();
  for (const [key, samples] of teamVenueSamples) {
    profiles.set(key, {
      average: samples.reduce((sum, value) => sum + value, 0) / samples.length,
      peak: Math.max(...samples),
      samples: samples.length,
    });
  }
  return profiles;
  })();

  attendanceCache.set(date, { expiresAt: Date.now() + 21600000, pending });
  try {
    const profiles = await pending;
    attendanceCache.set(date, { expiresAt: Date.now() + 21600000, profiles });
    if (attendanceCache.size > 5) attendanceCache.delete(attendanceCache.keys().next().value!);
    return profiles;
  } catch (error) {
    attendanceCache.delete(date);
    throw error;
  }
}

function occupancyAtmosphere(occupancy: number) {
  if (occupancy < 0.5) return 25 + (occupancy - 0.3) * 100;
  if (occupancy < 0.7) return 45 + (occupancy - 0.5) * 100;
  if (occupancy < 0.85) return 65 + (occupancy - 0.7) * 100;
  if (occupancy < 0.95) return 80 + (occupancy - 0.85) * 120;
  return 92 + (occupancy - 0.95) * 80;
}

async function loadNetRatings(date: string) {
  const ratings = new Map<string, TeamRating>();
  try {
    const response = await fetch(NCAA_DATA, { next: { revalidate: 900 }, headers: { Accept: 'application/json' } });
    if (!response.ok) return ratings;
    const payload: any = await response.json();
    if (!netReleaseIsCurrent(payload.updated, date)) return ratings;
    for (const row of Array.isArray(payload.data) ? payload.data : []) {
      const rank = Number(row.Rank);
      if (row.School && Number.isFinite(rank)) ratings.set(normalizeTeamName(row.School), { netRank: rank });
    }
  } catch {}
  return ratings;
}

async function loadKenPomRatings(date: string) {
  const ratings = new Map<string, number>();
  const apiKey = process.env.KENPOM_API_KEY;
  if (!apiKey) return ratings;

  try {
    const month = Number(date.slice(5, 7));
    const calendarYear = Number(date.slice(0, 4));
    const season = month >= 7 ? calendarYear + 1 : calendarYear;
    const response = await fetch(`${KENPOM_API}?endpoint=ratings&y=${season}`, {
      next: { revalidate: 21600 },
      headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) return ratings;
    const payload: any = await response.json();
    const rows = Array.isArray(payload) ? payload : Array.isArray(payload.data) ? payload.data : [];
    for (const row of rows) {
      const rank = Number(row.RankAdjEM);
      if (row.TeamName && Number.isFinite(rank)) ratings.set(normalizeTeamName(row.TeamName), rank);
    }
  } catch {}
  return ratings;
}

export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get('date') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'Use a date in YYYY-MM-DD format.' }, { status: 400 });
  }

  const espnDate = date.replaceAll('-', '');
  const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=${espnDate}&limit=500&groups=50`;

  try {
    const response = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`ESPN returned ${response.status}`);
    const payload: any = await response.json();
    const [netRatings, kenPomRatings, attendanceProfiles] = await Promise.all([loadNetRatings(date), loadKenPomRatings(date), loadRecentAttendance(date)]);
    const usingEarlySeasonModel = netRatings.size === 0 && kenPomRatings.size === 0;

    const teamRating = (name: string): TeamRating => {
      const key = normalizeTeamName(name);
      return { ...netRatings.get(key), kenPomRank: kenPomRatings.get(key) };
    };

    const games = (await Promise.all((payload.events ?? []).map(async (event: any) => {
      const competition = event.competitions?.[0] ?? {};
      const competitors = (competition.competitors ?? []) as EspnCompetitor[];
      const home = competitors.find((team) => team.homeAway === 'home');
      const away = competitors.find((team) => team.homeAway === 'away');
      if (!home || !away) return null;

      const rank = (team: EspnCompetitor) => {
        const value = team.curatedRank?.current;
        return value && value <= 25 ? value : undefined;
      };
      const record = (team: EspnCompetitor) => team.records?.find((item) => item.type === 'total')?.summary ?? '—';
      const homeRank = rank(home);
      const awayRank = rank(away);
      const bothRanked = Boolean(homeRank && awayRank);
      const oneRanked = Boolean(homeRank || awayRank);
      const state = event.status?.type?.state ?? 'pre';
      const margin = Math.abs(Number(home.score ?? 0) - Number(away.score ?? 0));
      const period = Number(event.status?.period ?? 0);
      const clockSeconds = Number(event.status?.clock ?? 0);
      const homeRecord = record(home);
      const awayRecord = record(away);
      const homeRecordKnown = homeRecord !== '—';
      const awayRecordKnown = awayRecord !== '—';
      const lowerDivisionOpponent = home.team.isActive === false || away.team.isActive === false;
      const homeWinPct = winPct(homeRecord);
      const awayWinPct = winPct(awayRecord);
      const oddsText = competition.odds?.[0]?.details ?? '';
      const spreadMatch = oddsText.match(/(-?\d+(?:\.\d+)?)$/);
      const spread = spreadMatch ? Math.abs(Number(spreadMatch[1])) : undefined;
      const rivalryLevel = rivalryLevels[pairKey(home.team.shortDisplayName, away.team.shortDisplayName)] ?? 0;
      const rivalryScore = rivalryPoints[rivalryLevel] ?? 0;
      const eventNote = competition.notes?.[0]?.headline ?? '';
      const homeProgramQuality = programQuality[home.team.shortDisplayName.toLowerCase()] ?? 0.52;
      const awayProgramQuality = programQuality[away.team.shortDisplayName.toLowerCase()] ?? 0.52;
      const homeRating = teamRating(home.team.shortDisplayName);
      const awayRating = teamRating(away.team.shortDisplayName);
      const averageRecordQuality = (homeWinPct + awayWinPct) / 2;
      const averageProgramQuality = (homeProgramQuality + awayProgramQuality) / 2;
      const provenQualityMatchup = homeProgramQuality >= 0.7 && awayProgramQuality >= 0.7;
      const eventDate = new Date(event.date);
      const utcHour = eventDate.getUTCHours();
      const utcDay = eventDate.getUTCDay();
      const timingBonus = (utcDay === 0 || utcDay === 6 ? 2 : 0) + (utcHour >= 23 || utcHour <= 4 ? 1 : 0);
      const rankedDemand = bothRanked ? 7 : oneRanked ? 4 : 0;
      const venueKey = String(competition.venue?.fullName ?? '').toLowerCase();
      const venueAdjustment = venueAtmosphereAdjustment[venueKey] ?? 0;
      const knownHomeAtmosphere = homeAtmosphere[home.team.shortDisplayName.toLowerCase()];
      const formAdjustment = clamp((homeWinPct - 0.5) * 10, -5, 5);
      const opponentDemand = Math.max(0, (awayProgramQuality - 0.52) * 12);

      const earlySeasonStrength = (apRank: number | undefined, programStrength: number, recordStrength: number) => {
        const baseline = clamp(programStrength * 0.65 + recordStrength * 0.35, 0.18, 0.94);
        if (apRank === undefined) return baseline;
        const apStrength = clamp(1.02 - (apRank - 1) * 0.012, 0.73, 1);
        return apStrength * 0.75 + baseline * 0.25;
      };
      const homeSeasonStrength = earlySeasonStrength(homeRank, homeProgramQuality, homeWinPct);
      const awaySeasonStrength = earlySeasonStrength(awayRank, awayProgramQuality, awayWinPct);
      const ratingCloseness = matchupRatingCloseness(homeRating, awayRating, homeRank, awayRank);
      const spreadCloseness = spread !== undefined ? clamp(1 - spread / 20, 0.12, 1) : undefined;
      const recordCloseness = !homeRecordKnown || !awayRecordKnown
        ? 0.28
        : clamp(1 - (Math.abs(homeWinPct - awayWinPct) * 0.6 + Math.abs(homeProgramQuality - awayProgramQuality) * 0.4), 0.22, 1);
      const projectedCloseness = lowerDivisionOpponent
        ? 0.16
        : spreadCloseness !== undefined && ratingCloseness !== undefined
          ? spreadCloseness * 0.72 + ratingCloseness * 0.28
          : spreadCloseness ?? ratingCloseness ?? recordCloseness;
      const competitiveness = 22 * projectedCloseness;
      const qualityIndex = matchupQualityIndex(
        homeRating,
        awayRating,
        usingEarlySeasonModel ? homeSeasonStrength : clamp(homeProgramQuality * 0.7 + homeWinPct * 0.3, 0.15, 0.9),
        usingEarlySeasonModel ? awaySeasonStrength : clamp(awayProgramQuality * 0.7 + awayWinPct * 0.3, 0.15, 0.9),
      );
      const matchupQuality = 50 * clamp(qualityIndex * 0.9 + averageRecordQuality * 0.1, 0, 1);
      const weakerEarlyStrength = Math.min(homeSeasonStrength, awaySeasonStrength);
      const strongerEarlyStrength = Math.max(homeSeasonStrength, awaySeasonStrength);
      const earlySeasonGuardrail = bothRanked
        ? { adjustment: 7, ceiling: 98, label: 'two current AP Top 25 teams', limited: false }
        : oneRanked && weakerEarlyStrength >= 0.68
          ? { adjustment: 3, ceiling: 92, label: 'current Top 25 team against a strong opponent', limited: false }
          : weakerEarlyStrength >= 0.72
            ? { adjustment: 3, ceiling: 90, label: 'two strong early-season teams', limited: false }
            : weakerEarlyStrength >= 0.62
              ? { adjustment: 0, ceiling: 82, label: 'two credible early-season teams', limited: false }
              : strongerEarlyStrength >= 0.75
                ? { adjustment: -4, ceiling: 72, label: 'one strong team but a weaker opponent', limited: true }
                : { adjustment: -8, ceiling: 60, label: 'limited early-season team quality', limited: true };
      const qualityGuardrail = usingEarlySeasonModel ? earlySeasonGuardrail : matchupQualityGuardrail(homeRating, awayRating);
      const attendanceProfile = attendanceProfiles.get(`${normalizeTeamName(home.team.shortDisplayName)}|${venueKey}`);
      const knownCapacity = venueCapacity[venueKey];
      const effectiveCapacity = knownCapacity ?? (attendanceProfile && attendanceProfile.samples >= 3 ? Math.ceil(attendanceProfile.peak / 0.94) : undefined);
      const historicalOccupancy = attendanceProfile && effectiveCapacity ? attendanceProfile.average / effectiveCapacity : undefined;
      const priorOccupancy = clamp(0.53 + homeProgramQuality * 0.3 + ((knownHomeAtmosphere ?? 60) - 60) / 250, 0.48, 0.92);
      const attendanceWeight = historicalOccupancy && attendanceProfile ? Math.min(0.75, attendanceProfile.samples * 0.2) : 0;
      const baselineOccupancy = historicalOccupancy
        ? priorOccupancy * (1 - attendanceWeight) + clamp(historicalOccupancy, 0.2, 1) * attendanceWeight
        : priorOccupancy;
      const projectedOccupancy = competition.neutralSite ? undefined : Math.round(clamp(
        baselineOccupancy
          + (bothRanked ? 0.08 : oneRanked ? 0.04 : 0)
          + Math.min(opponentDemand / 100, 0.06)
          + (rivalryLevel ? Math.min(rivalryLevel * 0.012, 0.06) : 0)
          + timingBonus * 0.01
          + formAdjustment / 250
          - (lowerDivisionOpponent ? 0.12 : 0),
        0.3,
        1,
      ) * 100);
      const occupancyScore = projectedOccupancy !== undefined ? occupancyAtmosphere(projectedOccupancy / 100) : 0;
      const demandScore = clamp(48 + rankedDemand * 4 + opponentDemand * 3 + rivalryLevel * 5 + timingBonus * 3, 35, 96);
      const intensityScore = knownHomeAtmosphere ?? 60;
      const crowdScore = Math.round(clamp(
        competition.neutralSite
          ? 48 + averageProgramQuality * 18 + rankedDemand + Math.min(rivalryScore, 3) + timingBonus
          : occupancyScore * 0.55 + intensityScore * 0.25 + demandScore * 0.15 + (50 + timingBonus * 10) * 0.05 + venueAdjustment,
        25,
        96,
      ));
      const crowdConfidence = lowerDivisionOpponent
        ? 'Low'
        : competition.neutralSite
          ? 'Medium'
          : attendanceProfile && knownCapacity && attendanceProfile.samples >= 3
            ? 'High'
            : effectiveCapacity || knownHomeAtmosphere !== undefined
              ? 'Medium'
              : 'Low';
      const nationalSignificance = bothRanked ? 5 : oneRanked ? 3 : 0;
      const crowdContribution = crowdScore * 0.08;
      const rawWatchability = competitiveness + crowdContribution + matchupQuality + rivalryScore + nationalSignificance + qualityGuardrail.adjustment;
      const contextCeiling = rivalryLevel === 5 ? Math.max(qualityGuardrail.ceiling, 78) : qualityGuardrail.ceiling;
      const scoreCeiling = lowerDivisionOpponent ? 48 : contextCeiling;
      const qualityRatio = clamp(matchupQuality / 50, 0, 1);
      // Give genuinely strong, competitive matchups a friendlier presentation
      // curve while preserving the quality ceilings for weak games.
      const pregamePresentationBoost = 6
        + (qualityRatio >= 0.75 ? 4 : qualityRatio >= 0.6 ? 2 : 0)
        + (projectedCloseness >= 0.75 ? 2 : 0);
      const pregameWatchability = Math.round(clamp(rawWatchability + pregamePresentationBoost, 0, scoreCeiling));
      const liveCloseness = clamp(40 - margin * 4, 0, 40);
      const liveProgress = period >= 3
        ? 25
        : period === 2
          ? 8 + clamp((1200 - clockSeconds) / 1200, 0, 1) * 12
          : clamp((1200 - clockSeconds) / 1200, 0, 1) * 6;
      const lateDrama = period >= 3
        ? 12
        : period === 2
          ? (clockSeconds <= 300 && margin <= 10 ? 6 : 0)
            + (clockSeconds <= 120 && margin <= 6 ? 8 : 0)
            + (clockSeconds <= 30 && margin <= 3 ? 8 : 0)
          : 0;
      const liveExcitement = state === 'in'
        ? Math.round(clamp(12 + liveCloseness + liveProgress + lateDrama + qualityRatio * 12 + rivalryScore, 30, 99))
        : undefined;

      // A finished game should retain what actually made it worth watching.
      // Previously every final reverted to its pregame prediction, which made
      // classic finishes and major upsets look ordinary after the buzzer.
      const homeScore = Number(home.score ?? 0);
      const awayScore = Number(away.score ?? 0);
      const winnerIsHome = homeScore > awayScore;
      const winnerRank = winnerIsHome ? homeRank : awayRank;
      const loserRank = winnerIsHome ? awayRank : homeRank;
      const winnerWasRoadTeam = !winnerIsHome && !competition.neutralSite;
      const rankedUpset = loserRank !== undefined && (winnerRank === undefined || winnerRank > loserRank);
      const upsetBonus = rankedUpset
        ? (loserRank <= 5 ? 10 : loserRank <= 10 ? 8 : 5)
          + (winnerRank === undefined ? 3 : Math.min(3, Math.max(0, Math.floor((winnerRank - loserRank) / 6))))
          + (winnerWasRoadTeam ? 3 : 0)
        : 0;
      const finalCloseness = clamp(32 - margin * 2, 0, 32);
      const finalDrama = period >= 3 ? 18 : margin <= 3 ? 14 : margin <= 6 ? 9 : margin <= 10 ? 4 : 0;
      const finalExcitement = state === 'post'
        ? Math.round(clamp(20 + finalCloseness + finalDrama + qualityRatio * 30 + upsetBonus + rivalryScore, 25, 99))
        : undefined;
      const gameProgress = period >= 3
        ? 1
        : period === 2
          ? 0.5 + clamp((1200 - clockSeconds) / 1200, 0, 1) * 0.5
          : clamp((1200 - clockSeconds) / 1200, 0, 1) * 0.5;
      // Keep the pregame model stable at tipoff, then let the real game take over.
      // By halftime the live situation is roughly half the score; late in the
      // second half and overtime it becomes the dominant signal.
      const liveWeight = state === 'in' ? clamp(0.05 + gameProgress * 0.89, 0.05, 0.94) : 0;
      const watchability = state === 'in' && liveExcitement !== undefined
        ? Math.round(clamp(pregameWatchability * (1 - liveWeight) + liveExcitement * liveWeight, 0, 99))
        : state === 'post' && finalExcitement !== undefined
          ? finalExcitement
          : pregameWatchability;
      const liveRankScore = state === 'in' && liveExcitement !== undefined
        ? watchability
        : undefined;
      let espnWinProbability;
      if (state === 'in') {
        try {
          const probability = await loadEspnProbability(String(event.id));
          if (probability.available) {
            const awayOutcome = probability.outcomes?.find((outcome) => outcome.teamId === away.team.id || outcome.team === away.team.shortDisplayName);
            const homeOutcome = probability.outcomes?.find((outcome) => outcome.teamId === home.team.id || outcome.team === home.team.shortDisplayName);
            if (awayOutcome && homeOutcome) {
              espnWinProbability = { away: awayOutcome.probability, home: homeOutcome.probability, asOf: probability.asOf };
            }
          }
        } catch {}
      }
      const liveFactors = state === 'in' ? [
        margin <= 3 ? 'one-possession game' : margin <= 8 ? 'close game' : null,
        period >= 3 ? 'overtime' : period === 2 && clockSeconds <= 300 ? 'late second half' : period === 2 ? 'second half' : 'first half',
        qualityRatio >= 0.78 ? 'high-quality matchup' : qualityRatio >= 0.65 ? 'solid team quality' : null,
        `${Math.round(liveWeight * 100)}% live-game weighting`,
      ].filter(Boolean) : [];

      const tags = [
        bothRanked ? 'Ranked matchup' : oneRanked ? 'Top 25 team' : null,
        projectedCloseness >= 0.82 ? 'Highly competitive' : projectedCloseness >= 0.7 ? 'Competitive matchup' : null,
        !oneRanked && !qualityGuardrail.limited ? 'Quality unranked matchup' : null,
        qualityGuardrail.limited ? 'Quality ceiling applied' : null,
        rivalryLevel === 5 ? 'Iconic rivalry' : rivalryLevel === 4 ? 'Major rivalry' : rivalryLevel ? 'Rivalry' : null,
        lowerDivisionOpponent ? 'Lower-division opponent' : null,
        eventNote || null,
        competition.neutralSite ? 'Neutral site' : null,
      ].filter(Boolean);
      const rankingReasons = [
        `${away.team.shortDisplayName}: ${awayRank ? `AP #${awayRank}` : usingEarlySeasonModel ? `unranked in AP · ${awayRecord}` : ratingLabel(awayRating)}`,
        `${home.team.shortDisplayName}: ${homeRank ? `AP #${homeRank}` : usingEarlySeasonModel ? `unranked in AP · ${homeRecord}` : ratingLabel(homeRating)}`,
        usingEarlySeasonModel ? 'early-season model: AP poll, records, betting line, and program strength' : null,
        qualityGuardrail.label,
        ratingCloseness !== undefined && ratingCloseness >= 0.8 ? 'closely matched team ratings' : null,
        spread !== undefined && spread <= 6 ? `${spread}-point betting line` : `${Math.round(competitiveness)} of 22 competitiveness points`,
        `${homeRecord} vs ${awayRecord} records`,
        lowerDivisionOpponent ? 'lower-division opponent limits the pregame ceiling' : null,
        qualityGuardrail.limited ? `team quality limits this game's pregame ceiling to ${scoreCeiling}` : null,
        provenQualityMatchup ? 'two proven quality programs' : null,
        rivalryScore ? `${rivalryLevel}/5 rivalry strength (${rivalryScore} points)` : null,
      ].filter(Boolean);

      return {
        id: Number(event.id),
        date: event.date,
        time: '',
        network: competition.broadcasts?.flatMap((item: any) => item.names ?? []).join(' · ') || 'Broadcast TBD',
        away: { id: away.team.id, name: away.team.shortDisplayName, short: away.team.abbreviation, record: awayRecord, rank: awayRank, netRank: awayRating.netRank, kenPomRank: awayRating.kenPomRank, color: `#${away.team.color || '456'}`, logo: away.team.logo, score: away.score },
        home: { id: home.team.id, name: home.team.shortDisplayName, short: home.team.abbreviation, record: homeRecord, rank: homeRank, netRank: homeRating.netRank, kenPomRank: homeRating.kenPomRank, color: `#${home.team.color || '456'}`, logo: home.team.logo, score: home.score },
        venue: competition.venue?.fullName || 'Venue TBD',
        city: [competition.venue?.address?.city, competition.venue?.address?.state].filter(Boolean).join(', ') || 'Location TBD',
        watchability,
        pregameWatchability,
        crowd: crowdScore,
        margin: state === 'pre' ? oddsText || 'Pregame matchup' : event.status?.type?.shortDetail || event.status?.type?.detail || '',
        tags,
        conference: 'NCAA Division I',
        state,
        status: event.status?.type?.shortDetail || event.status?.type?.description || '',
        liveExcitement,
        finalExcitement,
        liveRankScore,
        liveFactors,
        espnWinProbability,
        neutralSite: Boolean(competition.neutralSite),
        crowdConfidence,
        projectedOccupancy,
        crowdFactors: [
          competition.neutralSite ? 'neutral-site demand model' : projectedOccupancy !== undefined ? `${projectedOccupancy}% projected full` : null,
          attendanceProfile ? `${attendanceProfile.samples} recent ESPN home attendance${attendanceProfile.samples === 1 ? '' : 's'}` : null,
          knownCapacity ? 'curated venue-capacity baseline' : effectiveCapacity ? 'effective capacity estimated from recent venue peak' : attendanceProfile ? 'more attendance samples needed to estimate capacity' : null,
          !historicalOccupancy && knownHomeAtmosphere !== undefined ? 'historical home-intensity baseline' : !historicalOccupancy ? 'general home-intensity baseline' : null,
          venueAdjustment ? 'venue-specific adjustment' : null,
          opponentDemand >= 3 ? 'strong opponent demand' : null,
          rankedDemand ? 'ranked-team demand' : null,
          rivalryLevel ? 'rivalry demand' : null,
          lowerDivisionOpponent ? 'lower-division demand penalty' : null,
          timingBonus >= 2 ? 'weekend or evening boost' : null,
        ].filter(Boolean),
        rankingReasons,
        breakdown: { competitiveness: Math.round(competitiveness), crowd: Math.round(crowdContribution), matchupQuality: Math.round(matchupQuality), rivalry: rivalryScore, nationalSignificance },
      };
    }))).filter(Boolean);

    const baseOrder = [...games].sort((a: any, b: any) =>
      b.watchability - a.watchability
      || b.breakdown.matchupQuality - a.breakdown.matchupQuality
      || b.breakdown.competitiveness - a.breakdown.competitiveness,
    );
    const strongGameCount = baseOrder.filter((game: any) => game.watchability >= 70).length;
    const tenthBestScore = baseOrder[9]?.watchability ?? 100;
    let finalOrder = baseOrder;

    // On a genuinely weak slate, give ranked teams visibility without changing
    // their model score or letting the rule place them inside the top ten.
    if (baseOrder.length >= 15 && strongGameCount < 10 && tenthBestScore < 70) {
      const topTen = baseOrder.slice(0, 10);
      const rest = baseOrder.slice(10);
      const rankedVisibilityGames = rest
        .filter((game: any) => Boolean(game.away.rank || game.home.rank) && !game.tags.includes('Lower-division opponent'))
        .sort((a: any, b: any) => b.watchability - a.watchability || Math.min(a.away.rank ?? 99, a.home.rank ?? 99) - Math.min(b.away.rank ?? 99, b.home.rank ?? 99))
        .slice(0, 5);
      const promotedIds = new Set(rankedVisibilityGames.map((game: any) => game.id));
      const remainingGames = rest.filter((game: any) => !promotedIds.has(game.id));
      rankedVisibilityGames.forEach((game: any) => {
        if (baseOrder.findIndex((candidate: any) => candidate.id === game.id) >= 15) {
          game.tags = [...game.tags, 'Ranked slate priority'];
          game.rankingReasons = [...game.rankingReasons, 'top-15 visibility on a slate with fewer than ten strong matchups'];
        }
      });
      finalOrder = [...topTen, ...rankedVisibilityGames, ...remainingGames];
    }

    finalOrder.forEach((game: any, index: number) => { game.rankingOrder = index + 1; });

    return NextResponse.json({
      date,
      games: finalOrder,
      source: 'ESPN schedule reference',
      sourceUrl: 'https://www.espn.com/mens-college-basketball/schedule',
      ratingSources: { net: netRatings.size > 0, kenPom: kenPomRatings.size > 0, earlySeasonModel: usingEarlySeasonModel },
    });
  } catch (error) {
    return NextResponse.json({ error: 'The ESPN schedule could not be loaded right now.' }, { status: 502 });
  }
}
