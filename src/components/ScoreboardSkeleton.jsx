// Shimmering placeholder shown in place of the game list while the first
// fetch for a sport/date is still in flight -- replaces a plain "Loading
// scores…" text message with something that signals "content is coming" in
// roughly the shape it'll arrive in, rather than a blank pause.
function GameCardSkeleton() {
  return (
    <div className="game-card-skeleton" aria-hidden="true">
      <div className="skeleton-bar skeleton-bar--status" />
      <div className="skeleton-row">
        <div className="skeleton-circle" />
        <div className="skeleton-lines">
          <div className="skeleton-bar skeleton-bar--name" />
          <div className="skeleton-bar skeleton-bar--sub" />
        </div>
        <div className="skeleton-bar skeleton-bar--score" />
      </div>
      <div className="skeleton-row">
        <div className="skeleton-circle" />
        <div className="skeleton-lines">
          <div className="skeleton-bar skeleton-bar--name" />
          <div className="skeleton-bar skeleton-bar--sub" />
        </div>
        <div className="skeleton-bar skeleton-bar--score" />
      </div>
    </div>
  )
}

function ScoreboardSkeleton() {
  return (
    <div className="game-list">
      {Array.from({ length: 4 }, (_, i) => (
        <GameCardSkeleton key={i} />
      ))}
    </div>
  )
}

export default ScoreboardSkeleton
