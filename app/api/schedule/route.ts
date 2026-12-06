import { NextRequest, NextResponse } from 'next/server';
import { loadEspnProbability } from '@/lib/espn-probability';
import { netReleaseIsCurrent } from '@/lib/net-freshness';
import { matchupQualityGuardrail, matchupQualityIndex, matchupRatingCloseness, normalizeTeamName, rankStrength, ratingLabel, type TeamRating } from '@/lib/team-quality';

const NCAA_DATA = 'https://ncaa-api.henrygd.me/rankings/basketball-men/d1/ncaa-mens-basketball-net-rankings';
const KENPOM_API = 'https://kenpom.com/api.php';
const ESPN_BPI_API = 'https://site.web.api.espn.com/apis/fitt/v3/sports/basketball/mens-college-basketball/powerindex';
const RIVALRY_BONUS_POINTS = 5;
const NAILBITER_WINDOW_SECONDS = 420;
const NAILBITER_MARGIN = 5;
const AP_QUALITY_MAX_RANK = 25;
const KENPOM_QUALITY_MAX_RANK = 50;
const NET_QUALITY_MAX_RANK = 50;
const SIMILAR_GAME_SCORE_WINDOW = 8;
const BETTER_LIVE_GAME_ADVANTAGE = 6;
const MAX_LIVE_DEMOTION_WITHOUT_BETTER_GAME = 3;
const MAX_LIVE_DEMOTION_WITH_BETTER_GAME = 8;

// Netlify functions can remain warm between requests, but clients also send the
// fire history they have observed so a completed fire game is not forgotten
// when a different serverless instance handles the next refresh.
const fireGameHistory = new Map<number, number>();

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

// The supplied algorithm applies one fixed bonus to every verified rivalry.
// Rivalry level remains presentation context, not a second scoring adjustment.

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
const rivalryTeamAliases: Record<string, string> = {
  'arizona st': 'arizona state',
  'kansas st': 'kansas state',
  'michigan st': 'michigan state',
  "st mary's": "saint mary's",
};
const rivalryTeamName = (name: string) => {
  const normalized = name.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
  return rivalryTeamAliases[normalized] ?? normalized;
};
const pairKey = (a: string, b: string) => [rivalryTeamName(a), rivalryTeamName(b)].sort().join('|');

type AttendanceProfile = { average: number; peak: number; samples: number };
type RecentFormProfile = { wins: number; games: number; summary: string; score: number };
type HistoricalContext = {
  attendance: Map<string, AttendanceProfile>;
  recentForm: Map<string, RecentFormProfile>;
  powerRank: Map<string, number>;
  powerRating: Map<string, number>;
};
type AttendanceCacheEntry = { expiresAt: number; context?: HistoricalContext; pending?: Promise<HistoricalContext> };
const attendanceCache = new Map<string, AttendanceCacheEntry>();

async function loadHistoricalContext(date: string) {
  const cached = attendanceCache.get(date);
  if (cached?.context && cached.expiresAt > Date.now()) return cached.context;
  if (cached?.pending) return cached.pending;

  const pending = (async () => {
  const teamVenueSamples = new Map<string, number[]>();
  const completedGames: Array<{ date: number; home: string; away: string; homeScore: number; awayScore: number; neutral: boolean }> = [];
  const selectedDate = new Date(`${date}T12:00:00Z`);
  const dates = Array.from({ length: 35 }, (_, index) => {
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
        if (!competition || event.status?.type?.state !== 'post') continue;
        const home = (competition.competitors ?? []).find((team: EspnCompetitor) => team.homeAway === 'home');
        const away = (competition.competitors ?? []).find((team: EspnCompetitor) => team.homeAway === 'away');
        const homeScore = Number(home?.score);
        const awayScore = Number(away?.score);
        if (home?.team?.shortDisplayName && away?.team?.shortDisplayName && Number.isFinite(homeScore) && Number.isFinite(awayScore)) {
          completedGames.push({
            date: new Date(event.date).getTime(),
            home: normalizeTeamName(home.team.shortDisplayName),
            away: normalizeTeamName(away.team.shortDisplayName),
            homeScore,
            awayScore,
            neutral: Boolean(competition.neutralSite),
          });
        }
        const attendance = Number(competition?.attendance);
        if (competition.neutralSite || !Number.isFinite(attendance) || attendance <= 0) continue;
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

  // This rolling rating supplies full-field team quality before NET appears.
  // It rewards results against strong opponents and bounds margin influence.
  const elo = new Map<string, number>();
  const results = new Map<string, Array<{ date: number; won: boolean }>>();
  for (const game of completedGames.sort((a, b) => a.date - b.date)) {
    const homeElo = elo.get(game.home) ?? 1500;
    const awayElo = elo.get(game.away) ?? 1500;
    const homeAdvantage = game.neutral ? 0 : 55;
    const expectedHome = 1 / (1 + 10 ** ((awayElo - (homeElo + homeAdvantage)) / 400));
    const actualHome = game.homeScore > game.awayScore ? 1 : game.homeScore < game.awayScore ? 0 : 0.5;
    const margin = Math.abs(game.homeScore - game.awayScore);
    const marginMultiplier = Math.min(1.65, 1 + Math.log1p(margin) * 0.16);
    const change = 22 * marginMultiplier * (actualHome - expectedHome);
    elo.set(game.home, homeElo + change);
    elo.set(game.away, awayElo - change);
    results.set(game.home, [...(results.get(game.home) ?? []), { date: game.date, won: actualHome === 1 }]);
    results.set(game.away, [...(results.get(game.away) ?? []), { date: game.date, won: actualHome === 0 }]);
  }
  const ordered = [...elo.entries()].sort((a, b) => b[1] - a[1]);
  const powerRank = new Map(ordered.map(([team], index) => [team, index + 1]));
  const recentForm = new Map<string, RecentFormProfile>();
  for (const [team, teamResults] of results) {
    const lastFive = [...teamResults].sort((a, b) => b.date - a.date).slice(0, 5);
    const wins = lastFive.filter((result) => result.won).length;
    recentForm.set(team, {
      wins,
      games: lastFive.length,
      summary: `${wins}-${lastFive.length - wins} in last ${lastFive.length}`,
      score: lastFive.length ? wins / lastFive.length : 0.5,
    });
  }
  return { attendance: profiles, recentForm, powerRank, powerRating: elo };
  })();

  attendanceCache.set(date, { expiresAt: Date.now() + 21600000, pending });
  try {
    const context = await pending;
    attendanceCache.set(date, { expiresAt: Date.now() + 21600000, context });
    if (attendanceCache.size > 5) attendanceCache.delete(attendanceCache.keys().next().value!);
    return context;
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

async function loadEspnBpiRatings(date: string) {
  const ratings = new Map<string, number>();
  try {
    const month = Number(date.slice(5, 7));
    const calendarYear = Number(date.slice(0, 4));
    const season = month >= 7 ? calendarYear + 1 : calendarYear;
    const response = await fetch(`${ESPN_BPI_API}?season=${season}&limit=500`, {
      next: { revalidate: 21600 },
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return ratings;
    const payload: any = await response.json();
    for (const row of Array.isArray(payload.teams) ? payload.teams : []) {
      const bpi = row.categories?.find((category: any) => category.name === 'bpi');
      const rank = Number(bpi?.values?.[1]);
      const teamName = row.team?.shortDisplayName ?? row.team?.nickname;
      if (teamName && Number.isFinite(rank) && rank > 0) ratings.set(normalizeTeamName(teamName), rank);
    }
  } catch {}
  return ratings;
}

export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get('date') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'Use a date in YYYY-MM-DD format.' }, { status: 400 });
  }

  const clientFireHistory = new Set(
    (request.nextUrl.searchParams.get('fireHistory') ?? '')
      .split(',')
      .map(Number)
      .filter((id) => Number.isFinite(id) && id > 0)
      .slice(0, 100),
  );
  const historyCutoff = Date.now() - 36 * 60 * 60 * 1000;
  for (const [gameId, lastSeen] of fireGameHistory) {
    if (lastSeen < historyCutoff) fireGameHistory.delete(gameId);
  }

  const espnDate = date.replaceAll('-', '');
  const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=${espnDate}&limit=500&groups=50`;

  try {
    const response = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`ESPN returned ${response.status}`);
    const payload: any = await response.json();
    const [netRatings, kenPomRatings, bpiRatings, historicalContext] = await Promise.all([
      loadNetRatings(date),
      loadKenPomRatings(date),
      loadEspnBpiRatings(date),
      loadHistoricalContext(date),
    ]);
    const attendanceProfiles = historicalContext.attendance;
    const usingEarlySeasonModel = netRatings.size === 0 && kenPomRatings.size === 0 && bpiRatings.size === 0;

    const teamRating = (name: string): TeamRating => {
      const key = normalizeTeamName(name);
      return { ...netRatings.get(key), kenPomRank: kenPomRatings.get(key), bpiRank: bpiRatings.get(key) };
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
      const isRivalry = rivalryLevel > 0;
      const rivalryScore = isRivalry ? RIVALRY_BONUS_POINTS : 0;
      const eventNote = competition.notes?.[0]?.headline ?? '';
      const homeProgramQuality = programQuality[home.team.shortDisplayName.toLowerCase()] ?? 0.52;
      const awayProgramQuality = programQuality[away.team.shortDisplayName.toLowerCase()] ?? 0.52;
      const homeRating = teamRating(home.team.shortDisplayName);
      const awayRating = teamRating(away.team.shortDisplayName);
      const homeKey = normalizeTeamName(home.team.shortDisplayName);
      const awayKey = normalizeTeamName(away.team.shortDisplayName);
      const homeRecentForm = historicalContext.recentForm.get(homeKey);
      const awayRecentForm = historicalContext.recentForm.get(awayKey);
      const homePowerRank = historicalContext.powerRank.get(homeKey);
      const awayPowerRank = historicalContext.powerRank.get(awayKey);
      const homePowerStrength = rankStrength(homePowerRank);
      const awayPowerStrength = rankStrength(awayPowerRank);
      const teamIsHighQuality = (apRank: number | undefined, rating: TeamRating) =>
        (apRank !== undefined && apRank <= AP_QUALITY_MAX_RANK)
        || (rating.kenPomRank !== undefined && rating.kenPomRank <= KENPOM_QUALITY_MAX_RANK)
        || (rating.netRank !== undefined && rating.netRank <= NET_QUALITY_MAX_RANK)
        || (rating.bpiRank !== undefined && rating.bpiRank <= 50);
      const highQuality = (teamIsHighQuality(homeRank, homeRating) || (homePowerRank !== undefined && homePowerRank <= 50))
        && (teamIsHighQuality(awayRank, awayRating) || (awayPowerRank !== undefined && awayPowerRank <= 50));
      const averageRecordQuality = (homeWinPct + awayWinPct) / 2;
      const recentFormQuality = homeRecentForm && awayRecentForm
        ? (homeRecentForm.score + awayRecentForm.score) / 2
        : averageRecordQuality;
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
      const homeBaselineStrength = earlySeasonStrength(homeRank, homeProgramQuality, homeWinPct);
      const awayBaselineStrength = earlySeasonStrength(awayRank, awayProgramQuality, awayWinPct);
      const homeSeasonStrength = homePowerStrength !== undefined
        ? clamp(homePowerStrength * 0.62 + homeBaselineStrength * 0.28 + (homeRecentForm?.score ?? homeWinPct) * 0.1, 0.14, 1)
        : homeBaselineStrength;
      const awaySeasonStrength = awayPowerStrength !== undefined
        ? clamp(awayPowerStrength * 0.62 + awayBaselineStrength * 0.28 + (awayRecentForm?.score ?? awayWinPct) * 0.1, 0.14, 1)
        : awayBaselineStrength;
      const publishedRatingCloseness = matchupRatingCloseness(homeRating, awayRating, homeRank, awayRank);
      const powerCloseness = homePowerRank !== undefined && awayPowerRank !== undefined
        ? clamp(1 - Math.abs(homePowerRank - awayPowerRank) / 90, 0.2, 1)
        : undefined;
      const ratingCloseness = publishedRatingCloseness !== undefined && powerCloseness !== undefined
        ? publishedRatingCloseness * 0.65 + powerCloseness * 0.35
        : publishedRatingCloseness ?? powerCloseness;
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
      const matchupQuality = 50 * clamp(qualityIndex * 0.84 + recentFormQuality * 0.1 + averageRecordQuality * 0.06, 0, 1);
      const weakerEarlyStrength = Math.min(homeSeasonStrength, awaySeasonStrength);
      const strongerEarlyStrength = Math.max(homeSeasonStrength, awaySeasonStrength);
      const weakerPowerRank = homePowerRank !== undefined && awayPowerRank !== undefined ? Math.max(homePowerRank, awayPowerRank) : undefined;
      const strongerPowerRank = homePowerRank !== undefined && awayPowerRank !== undefined ? Math.min(homePowerRank, awayPowerRank) : undefined;
      const earlySeasonGuardrail = bothRanked
        ? { adjustment: 7, ceiling: 98, label: 'two current AP Top 25 teams', limited: false }
        : weakerPowerRank !== undefined && weakerPowerRank <= 50
          ? { adjustment: 6, ceiling: 97, label: 'two top-50 Courtside power teams', limited: false }
        : weakerPowerRank !== undefined && weakerPowerRank <= 100 && (strongerPowerRank ?? 999) <= 50
          ? { adjustment: 4, ceiling: 93, label: 'top-50 team against a top-100 opponent', limited: false }
        : weakerPowerRank !== undefined && weakerPowerRank <= 100
          ? { adjustment: 1, ceiling: 85, label: 'two top-100 Courtside power teams', limited: false }
        : weakerPowerRank !== undefined && weakerPowerRank > 150 && (strongerPowerRank ?? 999) > 150
          ? { adjustment: -12, ceiling: 54, label: 'both teams are outside the current top 150', limited: true }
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
          + timingBonus * 0.01
          + formAdjustment / 250
          - (lowerDivisionOpponent ? 0.12 : 0),
        0.3,
        1,
      ) * 100);
      const occupancyScore = projectedOccupancy !== undefined ? occupancyAtmosphere(projectedOccupancy / 100) : 0;
      const demandScore = clamp(48 + rankedDemand * 4 + opponentDemand * 3 + timingBonus * 3, 35, 96);
      const intensityScore = knownHomeAtmosphere ?? 60;
      const crowdScore = Math.round(clamp(
        competition.neutralSite
          ? 48 + averageProgramQuality * 18 + rankedDemand + timingBonus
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
      const rawWatchabilityWithoutRivalry = competitiveness + crowdContribution + matchupQuality + nationalSignificance + qualityGuardrail.adjustment;
      const scoreCeiling = lowerDivisionOpponent ? 48 : qualityGuardrail.ceiling;
      const qualityRatio = clamp(matchupQuality / 50, 0, 1);
      // Give genuinely strong, competitive matchups a friendlier presentation
      // curve while preserving the quality ceilings for weak games.
      const pregamePresentationBoost = 6
        + (qualityRatio >= 0.75 ? 4 : qualityRatio >= 0.6 ? 2 : 0)
        + (projectedCloseness >= 0.75 ? 2 : 0);
      const pregameWithoutRivalry = Math.round(clamp(rawWatchabilityWithoutRivalry + pregamePresentationBoost, 0, scoreCeiling));
      const pregameWatchability = Math.round(clamp(pregameWithoutRivalry + rivalryScore, 0, 100));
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
      // Closeness describes drama, not basketball quality. A close game between
      // two weak teams can still appear as a nail-biter, but it must not inherit
      // an elite Watchability score merely because the margin is small. The
      // matchup-quality tier therefore places a hard ceiling on both live and
      // final scores. Rivalries are added afterward as the one allowed bonus.
      const liveQualityCeiling = lowerDivisionOpponent
        ? 48
        : highQuality
          ? 99
          : qualityRatio >= 0.75
            ? 86
            : qualityRatio >= 0.65
              ? 76
              : qualityRatio >= 0.55
                ? 66
                : 58;
      const liveExcitementWithoutRivalry = state === 'in'
        ? Math.round(clamp(12 + liveCloseness + liveProgress + lateDrama + qualityRatio * 12, 30, liveQualityCeiling))
        : undefined;
      const liveExcitement = liveExcitementWithoutRivalry !== undefined
        ? Math.round(clamp(liveExcitementWithoutRivalry + rivalryScore, 30, 100))
        : undefined;

      const hasConfirmedLiveData = state === 'in'
        && home.score !== undefined
        && away.score !== undefined
        && Number.isFinite(margin)
        && Number.isFinite(period)
        && Number.isFinite(clockSeconds);
      const inNailbiterWindow = period >= 3 || (period === 2 && clockSeconds <= NAILBITER_WINDOW_SECONDS);
      const nailbiter = hasConfirmedLiveData && inNailbiterWindow && margin <= NAILBITER_MARGIN;
      const fire = nailbiter && highQuality;
      const eventId = Number(event.id);
      if (fire) fireGameHistory.set(eventId, Date.now());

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
      const finalQualityCeiling = liveQualityCeiling;
      const finalExcitementWithoutRivalry = state === 'post'
        ? Math.round(clamp(20 + finalCloseness + finalDrama + qualityRatio * 30 + upsetBonus, 25, finalQualityCeiling))
        : undefined;
      const finalExcitement = finalExcitementWithoutRivalry !== undefined
        ? Math.round(clamp(finalExcitementWithoutRivalry + rivalryScore, 25, 100))
        : undefined;
      const inferredCompletedFire = state === 'post' && highQuality && margin <= NAILBITER_MARGIN;
      const wasFireGame = fire
        || clientFireHistory.has(eventId)
        || fireGameHistory.has(eventId)
        || inferredCompletedFire;
      if (state === 'post' && wasFireGame) fireGameHistory.set(eventId, Date.now());
      const gameProgress = period >= 3
        ? 1
        : period === 2
          ? 0.5 + clamp((1200 - clockSeconds) / 1200, 0, 1) * 0.5
          : clamp((1200 - clockSeconds) / 1200, 0, 1) * 0.5;
      // Keep the pregame model stable at tipoff, then let the real game take over.
      // By halftime the live situation is roughly half the score; late in the
      // second half and overtime it becomes the dominant signal.
      const liveWeight = state === 'in' ? clamp(0.05 + gameProgress * 0.89, 0.05, 0.94) : 0;
      const watchability = state === 'in' && liveExcitementWithoutRivalry !== undefined
        ? Math.round(clamp(
            pregameWithoutRivalry * (1 - liveWeight) + liveExcitementWithoutRivalry * liveWeight + rivalryScore,
            0,
            100,
          ))
        : state === 'post' && finalExcitement !== undefined
          ? finalExcitement
          : pregameWatchability;
      const liveRankScore = state === 'in' && liveExcitement !== undefined
        ? fire ? 100 : watchability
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
        fire ? '🔥 high-quality nail-biter' : nailbiter ? 'nail-biter: five points or fewer in the final seven minutes' : null,
        margin <= 3 ? 'one-possession game' : margin <= 8 ? 'close game' : null,
        period >= 3 ? 'overtime' : period === 2 && clockSeconds <= 300 ? 'late second half' : period === 2 ? 'second half' : 'first half',
        highQuality ? 'both teams meet the AP/KenPom/NET/ESPN BPI quality rule' : qualityRatio >= 0.65 ? 'solid team quality' : 'close game, but limited team quality',
        isRivalry ? `verified rivalry: +${RIVALRY_BONUS_POINTS}` : null,
        `${Math.round(liveWeight * 100)}% live-game weighting`,
      ].filter(Boolean) : [];

      const tags = [
        fire ? '🔥 Fire game' : nailbiter ? 'Nail-biter' : null,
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
        homePowerRank && awayPowerRank ? `Courtside power: #${awayPowerRank} vs #${homePowerRank}, calculated from current-season results and opponent quality` : null,
        homeRecentForm && awayRecentForm ? `recent form: ${away.team.shortDisplayName} ${awayRecentForm.summary}; ${home.team.shortDisplayName} ${homeRecentForm.summary}` : null,
        usingEarlySeasonModel ? 'early-season model: current results, opponent quality, AP poll, recent form, and betting line' : null,
        qualityGuardrail.label,
        ratingCloseness !== undefined && ratingCloseness >= 0.8 ? 'closely matched team ratings' : null,
        spread !== undefined && spread <= 6 ? `${spread}-point betting line` : `${Math.round(competitiveness)} of 22 competitiveness points`,
        `${homeRecord} vs ${awayRecord} records`,
        lowerDivisionOpponent ? 'lower-division opponent limits the pregame ceiling' : null,
        qualityGuardrail.limited ? `team quality limits this game's pregame ceiling to ${scoreCeiling}` : null,
        state !== 'pre' && !highQuality ? `team quality limits live and final Watchability to ${liveQualityCeiling}${isRivalry ? ` before the ${RIVALRY_BONUS_POINTS}-point rivalry boost` : ''}` : null,
        provenQualityMatchup ? 'two proven quality programs' : null,
        rivalryScore ? `verified rivalry adds ${RIVALRY_BONUS_POINTS} points once` : null,
      ].filter(Boolean);

      const missingFields = [
        awayRating.kenPomRank === undefined ? 'away.kenpom_rank' : null,
        homeRating.kenPomRank === undefined ? 'home.kenpom_rank' : null,
        awayRating.netRank === undefined ? 'away.net_rank' : null,
        homeRating.netRank === undefined ? 'home.net_rank' : null,
        !awayRecentForm ? 'away.recent_form' : null,
        !homeRecentForm ? 'home.recent_form' : null,
        spread === undefined ? 'vegas_spread' : null,
        (state === 'pre' || state === 'in') && !espnWinProbability ? 'espn_win_probability' : null,
        state === 'in' && !hasConfirmedLiveData ? 'confirmed_live_clock_or_margin' : null,
      ].filter(Boolean);

      const pairedRankScore = (homeValue?: number, awayValue?: number) =>
        homeValue !== undefined && awayValue !== undefined
          ? Math.round(((rankStrength(homeValue) ?? 0) + (rankStrength(awayValue) ?? 0)) * 50)
          : null;
      const factorBreakdown = [
        {
          id: 'ap_rank',
          label: 'AP Ranking',
          score: pairedRankScore(homeRank, awayRank),
          max: 100,
          detail: `${away.team.shortDisplayName}: ${awayRank ? `#${awayRank}` : 'unranked'} · ${home.team.shortDisplayName}: ${homeRank ? `#${homeRank}` : 'unranked'}`,
          availabilityLabel: homeRank && awayRank ? undefined : 'Unranked',
        },
        {
          id: 'kenpom_rank',
          label: 'KenPom Ranking',
          score: pairedRankScore(homeRating.kenPomRank, awayRating.kenPomRank),
          max: 100,
          detail: `${away.team.shortDisplayName}: ${awayRating.kenPomRank ? `#${awayRating.kenPomRank}` : 'unavailable'} · ${home.team.shortDisplayName}: ${homeRating.kenPomRank ? `#${homeRating.kenPomRank}` : 'unavailable'}`,
          availabilityLabel: kenPomRatings.size ? 'Team not matched' : 'API key required',
        },
        {
          id: 'net_rank',
          label: 'NET Ranking',
          score: pairedRankScore(homeRating.netRank, awayRating.netRank),
          max: 100,
          detail: `${away.team.shortDisplayName}: ${awayRating.netRank ? `#${awayRating.netRank}` : 'unavailable'} · ${home.team.shortDisplayName}: ${homeRating.netRank ? `#${homeRating.netRank}` : 'unavailable'}`,
          availabilityLabel: netRatings.size ? 'Team not matched' : 'Not released yet',
        },
        {
          id: 'espn_bpi_rank',
          label: 'ESPN BPI Ranking',
          score: pairedRankScore(homeRating.bpiRank, awayRating.bpiRank),
          max: 100,
          detail: `${away.team.shortDisplayName}: ${awayRating.bpiRank ? `#${awayRating.bpiRank}` : 'unavailable'} · ${home.team.shortDisplayName}: ${homeRating.bpiRank ? `#${homeRating.bpiRank}` : 'unavailable'}`,
          availabilityLabel: bpiRatings.size ? 'Team not matched' : 'Feed unavailable',
        },
        {
          id: 'courtside_power',
          label: 'Courtside Power',
          score: pairedRankScore(homePowerRank, awayPowerRank),
          max: 100,
          detail: homePowerRank && awayPowerRank
            ? `${away.team.shortDisplayName}: #${awayPowerRank} · ${home.team.shortDisplayName}: #${homePowerRank} · current results, opponents, location, and margin`
            : 'More completed Division I results are needed.',
          availabilityLabel: 'Insufficient games',
        },
        {
          id: 'recent_form',
          label: 'Recent Form',
          score: homeRecentForm && awayRecentForm ? Math.round(recentFormQuality * 100) : null,
          max: 100,
          detail: homeRecentForm && awayRecentForm
            ? `${away.team.shortDisplayName}: ${awayRecentForm.summary} · ${home.team.shortDisplayName}: ${homeRecentForm.summary}`
            : 'A last-five sample is not available for both teams yet.',
          availabilityLabel: 'Insufficient games',
        },
        {
          id: 'vegas_spread',
          label: 'Vegas Odds',
          score: spreadCloseness !== undefined ? Math.round(spreadCloseness * 100) : null,
          max: 100,
          detail: spread !== undefined ? `${spread}-point projected margin` : 'Projected spread unavailable',
          availabilityLabel: 'No market offered',
        },
        {
          id: 'espn_win_probability',
          label: 'ESPN Win Probability',
          score: null,
          max: 100,
          detail: 'Loaded directly from ESPN when this game is opened.',
          availabilityLabel: 'Open game to load',
        },
      ];

      return {
        id: eventId,
        date: event.date,
        time: '',
        network: competition.broadcasts?.flatMap((item: any) => item.names ?? []).join(' · ') || 'Broadcast TBD',
        away: { id: away.team.id, name: away.team.shortDisplayName, short: away.team.abbreviation, record: awayRecord, rank: awayRank, netRank: awayRating.netRank, kenPomRank: awayRating.kenPomRank, bpiRank: awayRating.bpiRank, color: `#${away.team.color || '456'}`, logo: away.team.logo, score: away.score },
        home: { id: home.team.id, name: home.team.shortDisplayName, short: home.team.abbreviation, record: homeRecord, rank: homeRank, netRank: homeRating.netRank, kenPomRank: homeRating.kenPomRank, bpiRank: homeRating.bpiRank, color: `#${home.team.color || '456'}`, logo: home.team.logo, score: home.score },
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
        nailbiter,
        highQuality,
        fire,
        wasFireGame,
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
          lowerDivisionOpponent ? 'lower-division demand penalty' : null,
          timingBonus >= 2 ? 'weekend or evening boost' : null,
        ].filter(Boolean),
        rankingReasons,
        missingFields,
        watchabilityBreakdown: {
          factors: factorBreakdown,
          baseScore: pregameWatchability,
          rivalryBonus: isRivalry ? RIVALRY_BONUS_POINTS : null,
          live: state === 'in' ? {
            margin,
            clock: event.status?.type?.shortDetail || event.status?.type?.detail || '',
            period,
            nailbiter,
            fire,
            currentRank: null,
            assessment: liveFactors[0] ?? 'Live game in progress',
          } : null,
          final: state === 'post' ? { wasFireGame, baseRank: null, currentRank: null, reason: null } : null,
          missingFields,
        },
        algorithmInputs: {
          away: { apRank: awayRank ?? null, kenPomRank: awayRating.kenPomRank ?? null, netRank: awayRating.netRank ?? null, bpiRank: awayRating.bpiRank ?? null, courtsidePowerRank: awayPowerRank ?? null, recentForm: awayRecentForm ?? null },
          home: { apRank: homeRank ?? null, kenPomRank: homeRating.kenPomRank ?? null, netRank: homeRating.netRank ?? null, bpiRank: homeRating.bpiRank ?? null, courtsidePowerRank: homePowerRank ?? null, recentForm: homeRecentForm ?? null },
          vegasSpread: spread ?? null,
          espnWinProbability: espnWinProbability ?? null,
          liveMargin: state === 'in' ? margin : null,
          timeRemaining: state === 'in' ? clockSeconds : null,
          gameStatus: state === 'pre' ? 'pregame' : state === 'in' ? 'live' : 'final',
          period,
          isRivalry,
          liveQualityCeiling,
        },
        breakdown: { competitiveness: Math.round(competitiveness), crowd: Math.round(crowdContribution), matchupQuality: Math.round(matchupQuality), rivalry: rivalryScore, nationalSignificance },
      };
    }))).filter(Boolean);

    // Live drama may refine a game's score, but a strong matchup should not
    // collapse simply because it becomes a blowout. It can fall materially
    // only when another live game with a comparable pregame score is actually
    // delivering a clearly better contest.
    for (const game of games as any[]) {
      if (game.state !== 'in' || game.liveExcitement === undefined) continue;
      const betterComparableGame = (games as any[]).find((candidate) =>
        candidate.id !== game.id
        && candidate.state === 'in'
        && candidate.liveExcitement !== undefined
        && Math.abs(candidate.pregameWatchability - game.pregameWatchability) <= SIMILAR_GAME_SCORE_WINDOW
        && candidate.liveExcitement >= game.liveExcitement + BETTER_LIVE_GAME_ADVANTAGE,
      );
      const allowedDemotion = betterComparableGame
        ? MAX_LIVE_DEMOTION_WITH_BETTER_GAME
        : MAX_LIVE_DEMOTION_WITHOUT_BETTER_GAME;
      const protectedFloor = Math.max(0, game.pregameWatchability - allowedDemotion);
      const originalLiveScore = game.watchability;
      game.watchability = Math.max(game.watchability, protectedFloor);
      game.liveRankScore = game.fire ? 100 : game.watchability;
      const retentionReason = betterComparableGame
        ? `${betterComparableGame.away.name}–${betterComparableGame.home.name} is a similarly rated live game performing better; demotion is capped at ${allowedDemotion} points`
        : `no similarly rated live game is performing better; demotion is capped at ${allowedDemotion} points`;
      game.liveFactors = [...(game.liveFactors ?? []), retentionReason];
      game.rankingReasons = [...(game.rankingReasons ?? []), retentionReason];
      game.algorithmInputs = {
        ...game.algorithmInputs,
        unprotectedLiveScore: originalLiveScore,
        protectedLiveFloor: protectedFloor,
        comparableBetterGameId: betterComparableGame?.id ?? null,
      };
      if (game.watchabilityBreakdown?.live) {
        game.watchabilityBreakdown.live.retentionReason = retentionReason;
      }
    }

    const baseOrder = [...games].sort((a: any, b: any) =>
      b.watchability - a.watchability
      || b.breakdown.matchupQuality - a.breakdown.matchupQuality
      || b.breakdown.competitiveness - a.breakdown.competitiveness,
    );
    const strongGameCount = baseOrder.filter((game: any) => game.watchability >= 70).length;
    const tenthBestScore = baseOrder[9]?.watchability ?? 100;
    let normalOrder = baseOrder;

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
      normalOrder = [...topTen, ...rankedVisibilityGames, ...remainingGames];
    }

    normalOrder.forEach((game: any, index: number) => { game.baseRank = index + 1; });

    const activeFireGames = normalOrder
      .filter((game: any) => game.state === 'in' && game.fire)
      .sort((a: any, b: any) =>
        (a.algorithmInputs.liveMargin ?? Number.POSITIVE_INFINITY) - (b.algorithmInputs.liveMargin ?? Number.POSITIVE_INFINITY)
        || a.baseRank - b.baseRank
        || a.id - b.id,
      );
    const completedFireGames = normalOrder
      .filter((game: any) => game.state === 'post' && game.wasFireGame)
      .sort((a: any, b: any) =>
        a.baseRank - b.baseRank
        || new Date(b.date).getTime() - new Date(a.date).getTime()
        || a.id - b.id,
      );
    const overrideIds = new Set([...activeFireGames, ...completedFireGames].map((game: any) => game.id));
    const ordinaryGames = normalOrder.filter((game: any) => !overrideIds.has(game.id));
    let finalOrder = normalOrder;

    if (activeFireGames.length) {
      finalOrder = [...activeFireGames, ...completedFireGames, ...ordinaryGames];
    } else if (completedFireGames.length) {
      const bestCompletedFire = completedFireGames[0];
      const betterRemainingGame = ordinaryGames.find((game: any) =>
        (game.state === 'pre' || game.state === 'in') && game.baseRank < bestCompletedFire.baseRank,
      );
      const remainingOrdinaryGames = betterRemainingGame
        ? ordinaryGames.filter((game: any) => game.id !== betterRemainingGame.id)
        : ordinaryGames;
      finalOrder = betterRemainingGame
        ? [betterRemainingGame, ...completedFireGames, ...remainingOrdinaryGames]
        : [...completedFireGames, ...ordinaryGames];
    }

    finalOrder.forEach((game: any, index: number) => {
      game.rankingOrder = index + 1;
      if (game.watchabilityBreakdown?.live) {
        game.watchabilityBreakdown.live.currentRank = index + 1;
        game.watchabilityBreakdown.live.baseRank = game.baseRank;
      }
      if (game.watchabilityBreakdown?.final) {
        game.watchabilityBreakdown.final.baseRank = game.baseRank;
        game.watchabilityBreakdown.final.currentRank = index + 1;
        game.watchabilityBreakdown.final.reason = game.wasFireGame
          ? 'Completed fire-game placement follows the retained-fire rule.'
          : 'Final placement follows the normal base ranking.';
      }
      if (game.fire) {
        game.rankingReasons = [...game.rankingReasons, `🔥 temporary #${index + 1}: high-quality nail-biter override`];
      } else if (game.state === 'post' && game.wasFireGame) {
        game.rankingReasons = [...game.rankingReasons, `completed fire game retained at #${index + 1}; live labels removed`];
      }
    });

    return NextResponse.json({
      date,
      games: finalOrder,
      source: 'ESPN schedule reference',
      sourceUrl: 'https://www.espn.com/mens-college-basketball/schedule',
      ratingSources: {
        net: netRatings.size > 0,
        kenPom: kenPomRatings.size > 0,
        espnBpi: bpiRatings.size > 0,
        courtsidePower: historicalContext.powerRank.size > 0,
        recentForm: historicalContext.recentForm.size > 0,
        earlySeasonModel: usingEarlySeasonModel,
      },
      algorithm: {
        version: 'espn-bpi-full-field-quality-2026-12-05',
        rivalryBonusPoints: RIVALRY_BONUS_POINTS,
        nailbiterWindowSeconds: NAILBITER_WINDOW_SECONDS,
        nailbiterMargin: NAILBITER_MARGIN,
        highQualityThresholds: { ap: AP_QUALITY_MAX_RANK, kenPom: KENPOM_QUALITY_MAX_RANK, net: NET_QUALITY_MAX_RANK, espnBpi: 50, courtsidePower: 50 },
        liveRetention: {
          similarGameScoreWindow: SIMILAR_GAME_SCORE_WINDOW,
          betterLiveGameAdvantage: BETTER_LIVE_GAME_ADVANTAGE,
          maxDemotionWithoutBetterGame: MAX_LIVE_DEMOTION_WITHOUT_BETTER_GAME,
          maxDemotionWithBetterGame: MAX_LIVE_DEMOTION_WITH_BETTER_GAME,
        },
      },
    });
  } catch (error) {
    return NextResponse.json({ error: 'The ESPN schedule could not be loaded right now.' }, { status: 502 });
  }
}
