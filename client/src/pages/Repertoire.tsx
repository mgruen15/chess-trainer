import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.ts';
import { useAsync } from '../lib/useAsync.ts';
import { ColorChip, ProgressBar } from '../components/ui.tsx';
import { allLines, moveKey, trainingTree, userMoves } from '../../../shared/pgn.ts';
import { formatDue } from '../../../shared/srs.ts';

export default function RepertoirePage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const { data: rep, error, reload } = useAsync(() => api.repertoire(id), [id]);

  if (error) return <div className="page"><div className="error">{error}</div></div>;
  if (!rep) return <div className="page muted">Loading…</div>;

  const now = Date.now();
  const nextDue = Object.values(rep.cards).filter((c) => c.level > 0 && c.dueAt > now).sort((a, b) => a.dueAt - b.dueAt)[0];

  const remove = async () => {
    if (!confirm(`Delete "${rep.name}" and all its training progress? This cannot be undone.`)) return;
    await api.deleteRepertoire(rep.id);
    navigate('/');
  };
  const reset = async () => {
    if (!confirm(`Reset all training progress for "${rep.name}"?`)) return;
    await api.resetProgress(rep.id);
    reload();
  };
  const rename = async () => {
    const name = prompt('New name', rep.name);
    if (name && name.trim()) {
      await api.rename(rep.id, name.trim());
      reload();
    }
  };

  return (
    <div className="page">
      <Link to="/" className="back">← Home</Link>
      <header className="page-head">
        <div className="row gap">
          <ColorChip color={rep.color} />
          <div>
            <h1>{rep.name}</h1>
            <p className="muted">{rep.description}</p>
            {rep.sourceUrl && <a className="small" href={rep.sourceUrl} target="_blank" rel="noreferrer">Source: {rep.sourceUrl}</a>}
          </div>
        </div>
        <div className="row gap wrap">
          {rep.dueCards > 0 && <Link className="btn btn-primary" to={`/train/${rep.id}?mode=review`}>Review {rep.dueCards}</Link>}
          {rep.learnedCards < rep.totalCards && <Link className="btn btn-secondary" to={`/train/${rep.id}?mode=learn`}>Learn new</Link>}
          <Link className="btn btn-secondary" to={`/train/${rep.id}?mode=drill`}>Drill all</Link>
          <Link className="btn btn-secondary" to={`/explore/${rep.id}`}>Explore</Link>
        </div>
      </header>

      <section className="card">
        <ProgressBar value={rep.learnedCards} max={rep.totalCards} due={rep.dueCards} />
        <div className="rep-card-stats">
          <span><b>{rep.learnedCards}</b> / {rep.totalCards} moves learned</span>
          <span className={rep.dueCards ? 'due' : 'muted'}><b>{rep.dueCards}</b> due now</span>
          {nextDue && <span className="muted">Next review {formatDue(nextDue.dueAt)}</span>}
        </div>
      </section>

      <section>
        <h2>Chapters</h2>
        <div className="chapter-list">
          {rep.chapters.map((ch) => {
            const tree = trainingTree(ch.tree, rep.color);
            const keys = [...new Set(userMoves(tree, rep.color).map(moveKey))];
            const learned = keys.filter((k) => (rep.cards[k]?.level ?? 0) > 0).length;
            const due = keys.filter((k) => (rep.cards[k]?.level ?? 0) > 0 && rep.cards[k].dueAt <= now).length;
            const lines = allLines(tree).length;
            return (
              <div key={ch.id} className="card chapter">
                <div className="chapter-info">
                  <h3>{ch.name}</h3>
                  <div className="muted small">{lines} line{lines === 1 ? '' : 's'} · {keys.length} moves · {learned} learned{due ? ` · ${due} due` : ''}</div>
                  <ProgressBar value={learned} max={keys.length} due={due} />
                </div>
                <div className="row gap wrap">
                  {learned < keys.length && <Link className="btn btn-primary btn-sm" to={`/train/${rep.id}?mode=learn&chapter=${ch.idx}`}>Learn</Link>}
                  {due > 0 && <Link className="btn btn-primary btn-sm" to={`/train/${rep.id}?mode=review&chapter=${ch.idx}`}>Review</Link>}
                  <Link className="btn btn-secondary btn-sm" to={`/train/${rep.id}?mode=drill&chapter=${ch.idx}`}>Drill</Link>
                  <Link className="btn btn-ghost btn-sm" to={`/explore/${rep.id}?chapter=${ch.idx}`}>Explore</Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="row gap danger-zone">
        <button className="btn btn-ghost btn-sm" onClick={rename}>Rename</button>
        <button className="btn btn-ghost btn-sm" onClick={reset}>Reset progress</button>
        <button className="btn btn-danger btn-sm" onClick={remove}>Delete repertoire</button>
      </section>
    </div>
  );
}
