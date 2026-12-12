// Fetches live scoreboard data directly from ESPN's public (undocumented) site API.
// Called straight from the browser — no backend proxy. If ESPN's CORS
// headers don't allow browser requests, fetch() will reject and we log+surface
// the raw error instead of swallowing it, so it can be diagnosed.

export const SPORTS = [
  {
    key: 'nfl',
    label: 'NFL',
    url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
    logo: 'https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png',
    // Purely cosmetic per-sport accent (nav highlight color etc) — not tied
    // to any real team/league branding, just visual variety.
    accentColor: '#4C8DFF',
  },
  {
    key: 'ncaaf',
    label: 'NCAAF',
    url: 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard',
    logo: 'https://a.espncdn.com/redesign/assets/img/icons/ESPN-icon-football-college.png',
    accentColor: '#FF8A3D',
  },
  {
    key: 'mlb',
    label: 'MLB',
    url: 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard',
    logo: 'https://a.espncdn.com/i/teamlogos/leagues/500/mlb.png',
    accentColor: '#34D399',
  },
  {
    key: 'nhl',
    label: 'NHL',
    url: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard',
    logo: 'https://a.espncdn.com/i/teamlogos/leagues/500/nhl.png',
    accentColor: '#A78BFA',
  },
  {
    key: 'ncaab',
    label: 'NCAAB',
    url: 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard',
    logo: 'https://a.espncdn.com/redesign/assets/img/icons/NCAASports_MensBasketball.png',
    accentColor: '#2DD4BF',
  },
]

// ESPN's `status.type.state` is one of: 'pre' | 'in' | 'post'.
function normalizeStatus(state) {
  if (state === 'pre') return 'scheduled'
  if (state === 'in') return 'live'
  if (state === 'post') return 'final'
  return state ?? 'unknown'
}

function parseTeam(competitor) {
  const team = competitor?.team ?? {}
  // ESPN's "overall" record entry is typed 'total' for most sports, but
  // 'ytd' for NHL -- same meaning, different label.
  const record = competitor?.records?.find((r) => r.type === 'total' || r.type === 'ytd')?.summary ?? null
  const probablePitcher =
    competitor?.probables?.find((p) => p.name === 'probableStartingPitcher')?.athlete?.fullName ?? null

  return {
    id: team.id ?? null,
    name: team.displayName ?? team.name ?? 'Unknown',
    abbreviation: team.abbreviation ?? '',
    score: competitor?.score ?? null,
    homeAway: competitor?.homeAway ?? null,
    winner: competitor?.winner ?? false,
    logo: team.logo ?? team.logos?.[0]?.href ?? null,
    color: team.color ? `#${team.color}` : null,
    alternateColor: team.alternateColor ? `#${team.alternateColor}` : null,
    record,
    hits: competitor?.hits ?? null,
    errors: competitor?.errors ?? null,
    linescores: (competitor?.linescores ?? []).map((ls) => ({ period: ls.period, display: ls.displayValue })),
    probablePitcher,
  }
}

// ESPN marks the favored side with awayTeamOdds.favorite / homeTeamOdds.favorite
// booleans and gives an unsigned spread magnitude — more reliable than parsing
// the free-text `details` string (e.g. "CAR -1.5"), which we still keep as a
// fallback for whenever the structured fields don't clearly identify a
// favorite (e.g. a pick'em, or a sport/provider that omits them).
function parseOdds(competition) {
  const odds = competition?.odds?.[0]
  if (!odds) return null

  const favoriteSide = odds.awayTeamOdds?.favorite ? 'away' : odds.homeTeamOdds?.favorite ? 'home' : null

  return {
    provider: odds.provider?.name ?? null,
    spreadDetails: odds.details ?? null,
    spreadValue: typeof odds.spread === 'number' ? Math.abs(odds.spread) : null,
    favoriteSide,
    overUnder: odds.overUnder ?? null,
    // Already-signed American odds strings (e.g. "-142", "+118").
    moneylineAway: odds.moneyline?.away?.close?.odds ?? odds.moneyline?.away?.open?.odds ?? null,
    moneylineHome: odds.moneyline?.home?.close?.odds ?? odds.moneyline?.home?.open?.odds ?? null,
  }
}

const DOWN_NAMES = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' }

function parseAthleteAtBat(entry) {
  if (!entry?.athlete) return null
  return {
    name: entry.athlete.fullName ?? entry.athlete.displayName ?? null,
    summary: entry.summary ?? null,
  }
}

// The live "situation" object varies by sport: baseball has balls/strikes/outs,
// base runners, and the current batter/pitcher; football has down/distance/
// possession. Everything here is optional — a sport that doesn't provide a
// field just won't render it.
function parseSituation(competition, homeCompetitor, awayCompetitor) {
  const situation = competition?.situation
  if (!situation) return null

  const downDistance =
    situation.shortDownDistanceText ??
    situation.downDistanceText ??
    (situation.down && situation.distance
      ? `${DOWN_NAMES[situation.down] ?? situation.down} & ${situation.distance}`
      : null)

  // ESPN identifies the team with the ball by id (football only) -- match it
  // against the raw home/away competitor entries to know which side to badge
  // with the possession icon, independent of possessionText's abbreviation.
  const possessionId = situation.possession != null ? String(situation.possession) : null
  const homeId = homeCompetitor?.id ?? homeCompetitor?.team?.id
  const awayId = awayCompetitor?.id ?? awayCompetitor?.team?.id
  const possessionSide =
    possessionId && possessionId === String(homeId)
      ? 'home'
      : possessionId && possessionId === String(awayId)
        ? 'away'
        : null

  return {
    lastPlay: situation.lastPlay?.text ?? null,
    downDistance,
    possession: situation.possessionText ?? null,
    possessionSide,
    balls: situation.balls ?? null,
    strikes: situation.strikes ?? null,
    outs: situation.outs ?? null,
    onFirst: situation.onFirst ?? false,
    onSecond: situation.onSecond ?? false,
    onThird: situation.onThird ?? false,
    batter: parseAthleteAtBat(situation.batter),
    pitcher: parseAthleteAtBat(situation.pitcher),
  }
}

// ESPN tags each event with a season type (1 = preseason, 2 = regular
// season, 3 = postseason) -- surfaced on the parsed game so the UI can badge
// preseason games instead of hiding them.
function isPreseason(event) {
  return event.season?.type === 1
}

// TV/streaming networks carrying the game, e.g. [{market: 'national', names:
// ['TBS', 'truTV']}] -- a game can have several entries (national plus each
// team's regional feed), each with its own names list. Flattened, deduped,
// and joined into one display string ("TBS, truTV"); null when ESPN has
// nothing (common for lower-profile games), so the UI can omit the tag
// entirely rather than show an empty one.
function parseBroadcasts(competition) {
  const names = (competition?.broadcasts ?? []).flatMap((entry) => entry.names ?? [])
  const unique = [...new Set(names)]
  return unique.length > 0 ? unique.join(', ') : null
}

// Playoff round + series record, e.g. "ALDS | White Sox lead series 2-1".
// ESPN marks a playoff game with `series` (record/status, keyed by team
// abbreviation) and a separate `notes` entry carrying the round's short name
// ("ALDS - Game 4"). Regular-season games have neither, so this is null for
// them and the UI shows nothing.
function parseSeriesContext(competition, homeCompetitor, awayCompetitor) {
  const series = competition?.series
  if (!series || series.type !== 'playoff' || !series.summary) return null

  // ESPN's summary leads with a team abbreviation ("CHW lead series 2-1") --
  // swap in the full team name to match how teams are named everywhere else
  // in the app. Falls back to ESPN's text as-is if the format doesn't match
  // (e.g. a tied-series phrasing with no leading abbreviation) or the
  // abbreviation doesn't match either side.
  const match = series.summary.match(/^([A-Z]+)\s+(.*)$/)
  let summary = series.summary
  if (match) {
    const [, abbr, rest] = match
    const homeTeam = homeCompetitor?.team
    const awayTeam = awayCompetitor?.team
    if (abbr === homeTeam?.abbreviation) summary = `${homeTeam.displayName ?? abbr} ${rest}`
    else if (abbr === awayTeam?.abbreviation) summary = `${awayTeam.displayName ?? abbr} ${rest}`
  }

  const headline = competition?.notes?.find((note) => note.headline)?.headline ?? null
  const round = headline ? headline.split(' - ')[0].trim() : null

  return round ? `${round} | ${summary}` : summary
}

function parseEvent(event) {
  const competition = event.competitions?.[0]
  const competitors = competition?.competitors ?? []
  const home = competitors.find((c) => c.homeAway === 'home')
  const away = competitors.find((c) => c.homeAway === 'away')
  const statusType = event.status?.type ?? {}

  return {
    id: event.id,
    name: event.shortName ?? event.name,
    startTime: event.date,
    status: normalizeStatus(statusType.state),
    statusDetail: statusType.shortDetail ?? statusType.detail ?? statusType.description ?? '',
    isPreseason: isPreseason(event),
    home: parseTeam(home),
    away: parseTeam(away),
    odds: parseOdds(competition),
    situation: parseSituation(competition, home, away),
    broadcast: parseBroadcasts(competition),
    seriesContext: parseSeriesContext(competition, home, away),
  }
}

function parseScoreboard(json) {
  return (json.events ?? []).map(parseEvent)
}

async function fetchSportScoreboard({ key, label, url: baseUrl }, dateParam) {
  // ESPN's scoreboard defaults to whatever IT considers "today" when no
  // `dates` param is given — this can lag a full day behind the user's
  // actual local date (observed: ESPN serving yesterday's slate mid-day).
  // Always pass an explicit date so "today" means the user's local today.
  const url = dateParam ? `${baseUrl}?dates=${dateParam}` : baseUrl
  try {
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`)
    }
    const json = await response.json()
    return { key, label, url, dateParam, games: parseScoreboard(json), error: null }
  } catch (err) {
    // Surface the exact error (e.g. a CORS failure will show as a TypeError:
    // "Failed to fetch" here, with the real reason only visible in devtools).
    console.error(`[Scoreboard] Failed to fetch ${label} scoreboard from ${url}`, err)
    return { key, label, url, dateParam, games: [], error: err.message ?? String(err) }
  }
}

// Fetches a single sport's scoreboard by key and local date (YYYYMMDD), for
// the active-tab-only refresh loop (no point re-fetching sports/dates the
// user isn't looking at).
export async function fetchScoreboard(key, dateParam) {
  const sport = SPORTS.find((s) => s.key === key)
  if (!sport) throw new Error(`Unknown sport: ${key}`)
  return fetchSportScoreboard(sport, dateParam)
}

const MLB_SUMMARY_URL = 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/summary'

// ESPN's boxscore stat rows are keyed by human-readable label (e.g. "AB",
// "ERA") rather than fixed positions, so pull values out by label name —
// robust to ESPN reordering or adding columns.
function parseBoxScoreCategory(category) {
  const labels = category?.labels ?? []
  return (category?.athletes ?? []).map((entry) => {
    const stats = {}
    labels.forEach((label, i) => {
      stats[label] = entry.stats?.[i] ?? null
    })
    // `id` is ESPN's athlete id -- unique, unlike `name` (shortName), which
    // two different players can share (e.g. two "A. Johansson"s) and would
    // collide as a React list key.
    return {
      id: entry.athlete?.id ?? entry.athlete?.shortName,
      name: entry.athlete?.shortName ?? entry.athlete?.displayName ?? 'Unknown',
      stats,
    }
  })
}

function parseBoxScoreTeam(teamEntry) {
  const batting = teamEntry.statistics?.find((s) => s.type === 'batting')
  const pitching = teamEntry.statistics?.find((s) => s.type === 'pitching')
  return {
    abbreviation: teamEntry.team?.abbreviation ?? '',
    batting: parseBoxScoreCategory(batting),
    pitching: parseBoxScoreCategory(pitching),
  }
}

function ordinal(n) {
  const rem100 = n % 100
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`
  switch (n % 10) {
    case 1:
      return `${n}st`
    case 2:
      return `${n}nd`
    case 3:
      return `${n}rd`
    default:
      return `${n}th`
  }
}

// ESPN's play-by-play already comes with a ready-made human-readable
// description (including every runner who scored on multi-run plays), so we
// just filter to scoring plays and format the inning label ourselves.
function parseMlbScoringPlays(json) {
  const plays = json.plays ?? []
  return plays
    .filter((play) => play.scoringPlay)
    .map((play) => ({
      id: play.id,
      inningLabel: play.period ? `${play.period.type} ${ordinal(play.period.number)}` : '',
      text: play.text ?? '',
    }))
}

// Full player-level box score + scoring play log for one MLB game, fetched
// lazily (only once the card is actually expanded) from ESPN's per-event
// summary endpoint — the scoreboard endpoint only has team-level totals and
// no play-by-play at all.
export async function fetchMlbGameSummary(eventId) {
  const response = await fetch(`${MLB_SUMMARY_URL}?event=${eventId}`)
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`)
  }
  const json = await response.json()
  const teams = json.boxscore?.players ?? []
  return {
    boxScore: teams.map(parseBoxScoreTeam),
    scoringPlays: parseMlbScoringPlays(json),
  }
}

// NFL/NCAAF quarters/OT: period.number has no displayValue on this endpoint
// (unlike NHL), so format it ourselves. Regulation is 4 quarters; anything
// past that is overtime.
function formatFootballPeriodLabel(period) {
  if (!period?.number) return ''
  if (period.number <= 4) return `${ordinal(period.number)} Quarter`
  const otNumber = period.number - 4
  return otNumber <= 1 ? 'Overtime' : `${ordinal(otNumber)} Overtime`
}

// ESPN's top-level `scoringPlays` array is a precomputed convenience list —
// for some games (observed on lower-profile college football matchups) it
// comes back empty even though the game clearly has points on the board,
// apparently lagging behind the drive-by-drive data it's built from. Every
// play already carries the same `scoringPlay` flag inside `drives`, so fall
// back to scanning those when the convenience array is empty, rather than
// showing "no scoring yet" for a game that plainly has scoring. Drives (and
// the plays within each) are already in chronological order.
function extractScoringPlaysFromDrives(json) {
  const drives = json.drives?.previous ?? []
  return drives.flatMap((drive) => (drive.plays ?? []).filter((play) => play.scoringPlay))
}

// Both NFL and NCAAF's summary endpoints pre-filter scoring plays into their
// own top-level array (unlike MLB/NHL, which flag individual entries in the
// full `plays` list) — same shape for both.
function parseFootballScoringPlays(json) {
  const plays = json.scoringPlays?.length ? json.scoringPlays : extractScoringPlaysFromDrives(json)
  return plays.map((play) => ({
    id: play.id,
    inningLabel: formatFootballPeriodLabel(play.period),
    text: play.text ?? '',
  }))
}

const FOOTBALL_SUMMARY_URLS = {
  nfl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary',
  ncaaf: 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/summary',
}

// Display titles for football's box score categories -- unlike MLB (just
// batting + pitching), the NFL/NCAAF summary endpoint hands back up to ten
// of these per team, keyed by a lowercase `name` field (not `type`, which is
// what MLB's categories use instead). Any category ESPN adds that isn't in
// this map still renders, just under its raw name, rather than being
// dropped. NFL and NCAAF share this exact shape.
const FOOTBALL_CATEGORY_TITLES = {
  passing: 'Passing',
  rushing: 'Rushing',
  receiving: 'Receiving',
  fumbles: 'Fumbles',
  defensive: 'Defense',
  interceptions: 'Interceptions',
  kickReturns: 'Kick Returns',
  puntReturns: 'Punt Returns',
  kicking: 'Kicking',
  punting: 'Punting',
}

// Each category keeps its own `labels` (column headers) alongside its rows,
// unlike MLB's fixed BATTING_COLUMNS/PITCHING_COLUMNS -- football has too
// many categories with too little column overlap to hardcode, so the UI
// just renders whatever columns ESPN sends for each one. Categories with no
// athletes (nobody recorded that stat) are dropped rather than rendered
// empty.
function parseFootballBoxScoreTeam(teamEntry) {
  const categories = (teamEntry.statistics ?? [])
    .map((category) => {
      const rows = parseBoxScoreCategory(category)
      if (rows.length === 0) return null
      return {
        key: category.name,
        title: FOOTBALL_CATEGORY_TITLES[category.name] ?? category.name,
        labels: category.labels ?? [],
        rows,
      }
    })
    .filter(Boolean)
  return {
    abbreviation: teamEntry.team?.abbreviation ?? '',
    categories,
  }
}

// Full player-level box score + scoring play log for one NFL or NCAAF game,
// fetched lazily (only once the card is actually expanded) — one request
// covers both, since ESPN returns them from the same endpoint.
export async function fetchFootballGameSummary(sportKey, eventId) {
  const baseUrl = FOOTBALL_SUMMARY_URLS[sportKey]
  if (!baseUrl) throw new Error(`Unknown football sport: ${sportKey}`)

  const response = await fetch(`${baseUrl}?event=${eventId}`)
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`)
  }
  const json = await response.json()
  const teams = json.boxscore?.players ?? []
  return {
    boxScore: teams.map(parseFootballBoxScoreTeam),
    scoringPlays: parseFootballScoringPlays(json),
  }
}

// NHL's box score splits skaters into "forwards" and "defenses" categories
// (identical columns) plus a separate "goalies" category. Each category's
// `labels`/`athletes[].stats` follow the same label-indexed shape as MLB and
// football (see parseBoxScoreCategory), so values are pulled out by label
// name -- robust to ESPN reordering columns. Forwards and defenses are
// combined into one Skaters table; the UI doesn't need them split out.
// ESPN has no "points" stat, so it's computed here (goals + assists), and
// "SOG" is sourced from ESPN's `S` (shotsTotal) label -- ESPN's own `SOG`
// abbreviation means shootout goals, a different and much rarer stat.
function parseNhlSkaterRow(entry, labels) {
  const byLabel = {}
  labels.forEach((label, i) => {
    byLabel[label] = entry.stats?.[i] ?? null
  })
  const goals = Number(byLabel.G) || 0
  const assists = Number(byLabel.A) || 0
  return {
    id: entry.athlete?.id ?? entry.athlete?.shortName,
    name: entry.athlete?.shortName ?? entry.athlete?.displayName ?? 'Unknown',
    stats: {
      G: byLabel.G ?? '0',
      A: byLabel.A ?? '0',
      PTS: String(goals + assists),
      '+/-': byLabel['+/-'] ?? '0',
      SOG: byLabel.S ?? '0',
      PIM: byLabel.PIM ?? '0',
      TOI: byLabel.TOI ?? '-',
      HT: byLabel.HT ?? '0',
      BS: byLabel.BS ?? '0',
      FW: byLabel.FW ?? '0',
    },
  }
}

function parseNhlGoalieRow(entry, labels) {
  const byLabel = {}
  labels.forEach((label, i) => {
    byLabel[label] = entry.stats?.[i] ?? null
  })
  return {
    id: entry.athlete?.id ?? entry.athlete?.shortName,
    name: entry.athlete?.shortName ?? entry.athlete?.displayName ?? 'Unknown',
    stats: {
      SV: byLabel.SV ?? '0',
      SA: byLabel.SA ?? '0',
      GA: byLabel.GA ?? '0',
      'SV%': byLabel['SV%'] ?? '-',
      TOI: byLabel.TOI ?? '-',
    },
  }
}

// Team-level totals (shots, power play, faceoffs, etc) live in a separate
// flat `statistics` array on the `teams` entry, keyed by abbreviation --
// unrelated to the per-player `players` entry matched alongside it below.
function parseNhlTeamTotals(teamEntry) {
  const byAbbr = {}
  ;(teamEntry?.statistics ?? []).forEach((stat) => {
    byAbbr[stat.abbreviation] = stat.displayValue
  })
  const powerPlay =
    byAbbr.PPG != null && byAbbr.PPO != null ? `${byAbbr.PPG}/${byAbbr.PPO}` : null
  return {
    shots: byAbbr.S ?? null,
    powerPlay,
    faceoffPct: byAbbr['FO%'] ?? null,
    hits: byAbbr.HT ?? null,
    blockedShots: byAbbr.BS ?? null,
    pim: byAbbr.PIM ?? null,
  }
}

function parseNhlBoxScoreTeam(teamEntry, playersEntry) {
  const categories = playersEntry?.statistics ?? []
  const skaterCategories = categories.filter((c) => c.name === 'forwards' || c.name === 'defenses')
  const goalieCategory = categories.find((c) => c.name === 'goalies')

  const skaters = skaterCategories.flatMap((category) =>
    (category.athletes ?? []).map((athlete) => parseNhlSkaterRow(athlete, category.labels ?? []))
  )
  const goalies = (goalieCategory?.athletes ?? []).map((athlete) =>
    parseNhlGoalieRow(athlete, goalieCategory.labels ?? [])
  )

  return {
    abbreviation: teamEntry?.team?.abbreviation ?? '',
    skaters,
    goalies,
    totals: parseNhlTeamTotals(teamEntry),
  }
}

// NHL flags goals the same way MLB does (a `scoringPlay` flag inside the
// full `plays` list, period.displayValue already formatted as "1st"/"2nd"/
// etc), but each play also carries structured scorer/assister participants
// and a strength tag, so the text is built fresh here rather than reusing
// ESPN's own `play.text` -- lets the summary read like a broadcast call
// ("Auston Matthews (12) from Mitch Marner, William Nylander — Power Play,
// 14:32") instead of ESPN's terser "Matthews Goal (12) Wrist Shot, assists:
// ...". ytdGoals on the scorer participant is their season goal total
// through this goal, used for the "(12)".
function formatNhlGoalText(play) {
  const participants = play.participants ?? []
  const scorer = participants.find((p) => p.type === 'scorer')
  if (!scorer) return play.text ?? ''

  const assisters = participants.filter((p) => p.type === 'assister')
  const scorerName = scorer.athlete?.displayName ?? 'Unknown'
  const goalNum = scorer.ytdGoals != null ? ` (${scorer.ytdGoals})` : ''
  const assistText =
    assisters.length > 0 ? ` from ${assisters.map((a) => a.athlete?.displayName).join(', ')}` : ' unassisted'
  const strengthText = play.strength?.text
  const strengthTag = strengthText && strengthText !== 'Even Strength' ? ` — ${strengthText}` : ''
  const clock = play.clock?.displayValue ? `, ${play.clock.displayValue}` : ''

  return `${scorerName}${goalNum}${assistText}${strengthTag}${clock}`
}

function parseNhlScoringPlays(json) {
  const plays = json.plays ?? []
  return plays
    .filter((play) => play.scoringPlay)
    .map((play) => ({
      id: play.id,
      inningLabel: play.period?.displayValue ? `${play.period.displayValue} Period` : '',
      text: formatNhlGoalText(play),
    }))
}

const NHL_SUMMARY_URL = 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/summary'

// Full player-level box score (skaters, goalies, team totals) + scoring play
// log for one NHL game, fetched lazily (only once the card is actually
// expanded) -- same pattern as fetchMlbGameSummary/fetchFootballGameSummary.
// `teams` (team totals) and `players` (per-player stats) are parallel arrays
// from ESPN; matched by abbreviation rather than assumed index order.
export async function fetchNhlGameSummary(eventId) {
  const response = await fetch(`${NHL_SUMMARY_URL}?event=${eventId}`)
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`)
  }
  const json = await response.json()
  const teams = json.boxscore?.teams ?? []
  const players = json.boxscore?.players ?? []
  const boxScore = teams.map((teamEntry) => {
    const playersEntry = players.find((p) => p.team?.abbreviation === teamEntry.team?.abbreviation)
    return parseNhlBoxScoreTeam(teamEntry, playersEntry)
  })
  return {
    boxScore,
    scoringPlays: parseNhlScoringPlays(json),
  }
}

// College basketball's box score is simpler than the other sports': one flat
// per-player stat category per team (MIN, PTS, FG, 3PT, FT, REB, AST, TO,
// STL, BLK, OREB, DREB, PF, in that order) instead of several, so it's
// parsed directly with the same shared parseBoxScoreCategory MLB/football
// use. There's no scoring-play log here by design -- a made basket happens
// every 20-30 seconds, nothing like the rare, discrete goals/runs/touchdowns
// the other sports' scoring summaries list.
const NCAAB_SUMMARY_URL = 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary'

// Team-level totals: a curated subset of the (20+) stats ESPN returns,
// matching the line ESPN's own box score page leads with. The short code
// for each ("REB", "AST", etc) is inconsistently split across two fields --
// most entries carry it as `abbreviation` (with `label` spelled out in
// full, e.g. "Rebounds"), but the makes-attempts lines (e.g. "19-40" for FG)
// have no `abbreviation` at all and use `label` directly ("FG"). Falling
// back to `label` when `abbreviation` is absent covers both.
const NCAAB_TOTALS_CODES = ['FG', '3PT', 'FT', 'REB', 'AST', 'STL', 'BLK', 'TO', 'PF']

function parseNcaabTeamTotals(teamEntry) {
  const byCode = {}
  ;(teamEntry?.statistics ?? []).forEach((stat) => {
    byCode[stat.abbreviation ?? stat.label] = stat.displayValue
  })
  const totals = {}
  NCAAB_TOTALS_CODES.forEach((code) => {
    totals[code] = byCode[code] ?? null
  })
  return totals
}

function parseNcaabBoxScoreTeam(teamEntry, playersEntry) {
  const category = playersEntry?.statistics?.[0]
  return {
    abbreviation: teamEntry?.team?.abbreviation ?? '',
    labels: category?.labels ?? [],
    rows: parseBoxScoreCategory(category),
    totals: parseNcaabTeamTotals(teamEntry),
  }
}

// Full player-level box score for one college basketball game, fetched
// lazily (only once the card is actually expanded) -- same pattern as the
// other sports' fetch*GameSummary functions.
export async function fetchNcaabGameSummary(eventId) {
  const response = await fetch(`${NCAAB_SUMMARY_URL}?event=${eventId}`)
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`)
  }
  const json = await response.json()
  const teams = json.boxscore?.teams ?? []
  const players = json.boxscore?.players ?? []
  const boxScore = teams.map((teamEntry) => {
    const playersEntry = players.find((p) => p.team?.abbreviation === teamEntry.team?.abbreviation)
    return parseNcaabBoxScoreTeam(teamEntry, playersEntry)
  })
  return { boxScore }
}

// Scoring plays only (no box score) for sports that don't have a full
// dedicated detail view yet. Returns [] for sports without a known summary
// endpoint/shape rather than throwing, so callers can treat "unsupported"
// and "no plays yet" the same way. Currently empty -- NFL, NCAAF, MLB, NHL,
// and NCAAB all have their own dedicated fetch with a full box score; kept
// around as the fallback path for any future sport that only needs scoring
// plays.
const SCORING_SUMMARY_URLS = {}

export async function fetchScoringPlays(sportKey, eventId) {
  const baseUrl = SCORING_SUMMARY_URLS[sportKey]
  if (!baseUrl) return []

  const response = await fetch(`${baseUrl}?event=${eventId}`)
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`)
  }
  await response.json()
  return []
}

// Cached per sport for the session -- the team list doesn't change while the
// app is open, and the favorites screen may be opened more than once.
const teamsCache = {}

// Full team roster for a sport (for the favorites picker). ESPN's own
// `/teams` endpoint (site.api.espn.com/apis/site/v2/sports/.../teams) looks
// like the obvious choice -- same host and base path as the scoreboard --
// but unlike every other endpoint this app calls, ESPN serves it with no
// `Access-Control-Allow-Origin` header at all (confirmed via curl: every
// other endpoint we use, including this same sport's own scoreboard, sends
// `access-control-allow-origin: *`; `/teams` sends none, for every sport and
// every query string tried). A browser fetch() to it is blocked by CORS
// before the response body is ever seen -- and when that fetch happens
// inside the service worker's fetch handler, Workbox reports the resulting
// rejection as an opaque "no-response" error, which reads like a
// service-worker bug but isn't one; the exact same fetch() fails identically
// from the main thread with no service worker involved at all.
//
// ESPN's standings endpoint (a different base path: `/apis/v2/sports/...`
// instead of `/apis/site/v2/sports/...`) does send CORS headers and happens
// to include every team's id/name/abbreviation/logo grouped by
// conference/division -- and for college football specifically, it's
// scoped to FBS (~125 teams) rather than every division ESPN tracks
// (750+), which is what we want for a usable picker anyway.
export async function fetchTeams(sportKey) {
  if (teamsCache[sportKey]) return teamsCache[sportKey]

  const sport = SPORTS.find((s) => s.key === sportKey)
  if (!sport) throw new Error(`Unknown sport: ${sportKey}`)

  const promise = (async () => {
    const url = sport.url.replace('/apis/site/v2/sports/', '/apis/v2/sports/').replace(/\/scoreboard$/, '/standings')
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`)
    }
    const json = await response.json()
    const groups = json.children?.length ? json.children : [json]
    return groups
      .flatMap((group) => group.standings?.entries ?? [])
      .map((entry) => entry.team)
      .filter(Boolean)
      .map((team) => ({
        id: team.id,
        name: team.displayName ?? team.name ?? 'Unknown',
        abbreviation: team.abbreviation ?? '',
        logo: team.logos?.[0]?.href ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  })()

  // Don't cache a failed fetch -- let a later attempt retry.
  promise.catch(() => {
    delete teamsCache[sportKey]
  })
  teamsCache[sportKey] = promise
  return promise
}
