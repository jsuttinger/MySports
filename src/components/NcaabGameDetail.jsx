import { useEffect, useRef, useState } from 'react'
import Chevron from './Chevron'
import { fetchNcaabGameSummary } from '../services/espnApi'

// Side-by-side team totals (FG, 3PT, FT, rebounds, etc) -- shown once at the
// top of the box score rather than repeated inside each team's own player
// table below. Same pattern as NhlGameDetail's TeamTotals.
function TeamTotals({ teams }) {
  const columns = Object.keys(teams[0]?.totals ?? {})
  const hasAny = teams.some((team) => columns.some((col) => team.totals?.[col] != null))
  if (!hasAny) return null

  return (
    <div className="full-box__table-wrap">
      <table className="box-score">
        <thead>
          <tr>
            <th></th>
            {columns.map((col) => (
              <th key={col}>{col}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {teams.map((team) => (
            <tr key={team.abbreviation}>
              <td className="box-score__team">{team.abbreviation}</td>
              {columns.map((col) => (
                <td key={col}>{team.totals?.[col] ?? '-'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Just one flat player stat table per team (unlike MLB's batting/pitching or
// NHL's skaters/goalies splits) -- MIN, PTS, FG, 3PT, FT, REB, AST, TO, STL,
// BLK, OREB, DREB, PF, in whatever order ESPN sends them.
function StatTable({ labels, rows }) {
  if (!rows || rows.length === 0) return null

  return (
    <div className="full-box__section">
      <h4 className="section-heading">Players</h4>
      <div className="full-box__table-wrap">
        <table className="full-box__table">
          <thead>
            <tr>
              <th className="full-box__name-col"></th>
              {labels.map((col) => (
                <th key={col}>{col}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id ?? row.name}>
                <td className="full-box__name-col">{row.name}</td>
                {labels.map((col) => (
                  <td key={col}>{row.stats[col] ?? '-'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// Matches a box-score entry (only an abbreviation, from ESPN's summary
// endpoint) back to the richer team object the scoreboard already gave us
// (name, logo, home/away), so the section header can show more than just
// three letters and pick up that team's card-glow color for its accent bar.
function matchTeam(abbreviation, awayTeam, homeTeam) {
  if (homeTeam?.abbreviation === abbreviation) return { team: homeTeam, isHome: true }
  if (awayTeam?.abbreviation === abbreviation) return { team: awayTeam, isHome: false }
  return { team: null, isHome: false }
}

function FullBoxScore({ teams, awayTeam, homeTeam }) {
  return (
    <div className="full-box">
      <TeamTotals teams={teams} />
      {teams.map((team) => {
        const { team: matched, isHome } = matchTeam(team.abbreviation, awayTeam, homeTeam)
        return (
          <div
            key={team.abbreviation}
            className="full-box__team"
            style={{ '--full-box-accent': isHome ? 'var(--home-glow)' : 'var(--away-glow)' }}
          >
            <div className="full-box__team-header">
              {matched?.logo && <img className="full-box__team-logo" src={matched.logo} alt="" aria-hidden="true" />}
              <span className="full-box__team-name">{matched?.name ?? team.abbreviation}</span>
            </div>
            <StatTable labels={team.labels} rows={team.rows} />
          </div>
        )
      })}
    </div>
  )
}

// Same collapsible pattern as the other sports' Full Box Score: purely
// presentational, hidden by default, revealing whatever the parent has
// already fetched.
function FullBoxScoreToggle({ teams, awayTeam, homeTeam, loading, error }) {
  const [open, setOpen] = useState(false)
  const hasStats = teams?.some((team) => team.rows.length > 0)

  function handleClick(event) {
    // Don't let this bubble up to the card's own tap-to-collapse handler.
    event.stopPropagation()
    setOpen((current) => !current)
  }

  return (
    <div className="full-box-toggle">
      <button type="button" className="full-box-toggle__button" onClick={handleClick} aria-expanded={open}>
        {open ? 'Hide Full Box Score' : 'Full Box Score'}
        <Chevron expanded={open} />
      </button>
      {open && (
        <div className="full-box-toggle__content">
          {loading && <p className="game-detail__placeholder">Loading full box score…</p>}
          {error && <p className="state-message--error">Couldn't load box score: {error}</p>}
          {!loading && !error && !hasStats && <p className="game-detail__placeholder">Not available yet.</p>}
          {hasStats && <FullBoxScore teams={teams} awayTeam={awayTeam} homeTeam={homeTeam} />}
        </div>
      )}
    </div>
  )
}

// College basketball has no multi-game series/scoring-summary concept worth
// a dedicated list (a made basket happens every 20-30 seconds, nothing like
// the other sports' rare, discrete scoring plays) -- so unlike
// MlbGameDetail/FootballGameDetail/NhlGameDetail, there's no ScoringSummary
// here, just the live last-play line (same as everywhere else) and the Full
// Box Score toggle.
function NcaabGameDetail({ game, expanded, lastUpdated }) {
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const hasLoadedRef = useRef(false)

  // Same pattern as the other sports' detail views: fetch once the card is
  // actually expanded (not scheduled games, which have nothing yet), then
  // refetch every time `lastUpdated` changes -- i.e. every time the main
  // feed itself refreshes (its own 60s timer, the tab/app regaining
  // visibility, or a manual pull-to-refresh/refresh-button tap) -- for as
  // long as the card stays expanded and the game is still live.
  useEffect(() => {
    if (!expanded || game.status === 'scheduled') return

    let cancelled = false

    function load() {
      if (!hasLoadedRef.current) setLoading(true)
      fetchNcaabGameSummary(game.id)
        .then((result) => {
          if (cancelled) return
          hasLoadedRef.current = true
          setSummary(result)
          setError(null)
        })
        .catch((err) => {
          if (cancelled) return
          console.error(`[Scoreboard] Failed to fetch NCAAB game summary for event ${game.id}`, err)
          if (!hasLoadedRef.current) setError(err.message ?? String(err))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }

    load()

    return () => {
      cancelled = true
    }
  }, [expanded, game.id, game.status, game.status === 'live' ? lastUpdated : null])

  const hasLastPlay = Boolean(game.situation?.lastPlay)

  if (game.status === 'scheduled') {
    return (
      <div className="game-detail">
        <p className="game-detail__placeholder">No additional info yet.</p>
      </div>
    )
  }

  return (
    <div className="game-detail">
      {hasLastPlay && <p className="game-detail__note">{game.situation.lastPlay}</p>}
      <FullBoxScoreToggle
        teams={summary?.boxScore}
        awayTeam={game.away}
        homeTeam={game.home}
        loading={loading}
        error={error}
      />
    </div>
  )
}

export default NcaabGameDetail
