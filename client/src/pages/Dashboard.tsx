import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.ts';
import { useAsync } from '../lib/useAsync.ts';
import { ColorChip, ProgressBar } from '../components/ui.tsx';
import type { RepertoireSummary, Stats } from '../../../shared/types.ts';

function Heatmap({ activity }: { activity: Stats['activity'] }) {
  const counts = new Map(activity.map((a) => [a.day, a.count]));
  const weeks = 26;
  const today = new Date();
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const cells: { day: string; count: number; future: boolean }[] = [];
  // Columns are weeks (Monday on top), the last column is the current week.
  const d = new Date(today);
  d.setDate(today.getDate() - ((today.getDay() + 6) % 7) - (weeks - 1) * 7);
  for (let i = 0; i < weeks * 7; i++) {
    const day = fmt(d);
    cells.push({ day, count: counts.get(day) ?? 0, future: d > today });
    d.setDate(d.getDate() + 1);
  }
  const level = (c: number) => (c === 0 ? 0 : c < 10 ? 1 : c < 30 ? 2 : c < 60 ? 3 : 4);
  return (
    <div className="heatmap">
      {cells.map((c) => (
        <div
          key={c.day}
          className={`heat heat-${c.future ? 'future' : level(c.count)}`}
          title={`${c.day}: ${c.count} moves trained`}
        />
      ))}
    </div>
  );
}

function RepertoireCard({ r }: { r: RepertoireSummary }) {
  const navigate = useNavigate();
  const newCount = r.totalCards - r.learnedCards;
  return (
    <div className="card rep-card" onClick={() => navigate(`/rep/${r.id}`)}>
      <div className="rep-card-head">
        <ColorChip color={r.color} />
        <div>
          <h3>{r.name}</h3>
          <div className="muted small">{r.chapterCount} chapters · {r.totalCards} moves {r.source === 'lichess' && '· Lichess'}</div>
        </div>
      </div>
      <p className="muted rep-desc">{r.description}</p>
      <ProgressBar value={r.learnedCards} max={r.totalCards} due={r.dueCards} />
      <div className="rep-card-stats small">
        <span><b>{r.learnedCards}</b> learned</span>
        <span className={r.dueCards ? 'due' : 'muted'}><b>{r.dueCards}</b> due</span>
        <span className="muted"><b>{newCount}</b> new</span>
      </div>
      <div className="row gap" onClick={(e) => e.stopPropagation()}>
        {r.dueCards > 0 && <Link className="btn btn-primary" to={`/train/${r.id}?mode=review`}>Review {r.dueCards}</Link>}
        {newCount > 0 && <Link className={`btn ${r.dueCards ? 'btn-secondary' : 'btn-primary'}`} to={`/train/${r.id}?mode=learn`}>Learn new</Link>}
        {newCount === 0 && r.dueCards === 0 && <Link className="btn btn-secondary" to={`/train/${r.id}?mode=drill`}>Drill</Link>}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const reps = useAsync(api.repertoires, []);
  const stats = useAsync(api.stats, []);
  const s = stats.data;
  const mostDue = [...(reps.data ?? [])].sort((a, b) => b.dueCards - a.dueCards)[0];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Opening training</h1>
          <p className="muted">Learn your repertoire move by move. Reviews come back right before you would forget them.</p>
        </div>
        {mostDue && mostDue.dueCards > 0 ? (
          <Link className="btn btn-primary btn-lg" to={`/train/${mostDue.id}?mode=review`}>
            Review {s?.totalDue ?? mostDue.dueCards} due moves
          </Link>
        ) : (
          <Link className="btn btn-primary btn-lg" to="/play">Play a game</Link>
        )}
      </header>

      <section className="stat-row">
        <div className="stat"><div className="stat-value">{s?.totalDue ?? '–'}</div><div className="stat-label">Due now</div></div>
        <div className="stat"><div className="stat-value">{s?.totalLearned ?? '–'}</div><div className="stat-label">Moves learned</div></div>
        <div className="stat"><div className="stat-value">🔥 {s?.streak ?? 0}</div><div className="stat-label">Day streak</div></div>
        <div className="stat">
          <div className="stat-value">{s?.accuracy30d != null ? `${Math.round(s.accuracy30d * 100)}%` : '–'}</div>
          <div className="stat-label">Accuracy (30 days)</div>
        </div>
      </section>

      {s && (
        <section className="card">
          <div className="row between">
            <h2>Activity</h2>
            <span className="muted small">{s.reviewsToday} moves trained today</span>
          </div>
          <Heatmap activity={s.activity} />
        </section>
      )}

      <section>
        <div className="row between">
          <h2>Your repertoires</h2>
          <Link className="btn btn-ghost" to="/import">+ Import from Lichess / PGN</Link>
        </div>
        {reps.error && <div className="error">{reps.error}</div>}
        <div className="rep-grid">
          {reps.data?.map((r) => <RepertoireCard key={r.id} r={r} />)}
        </div>
      </section>
    </div>
  );
}
