import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type StudyPreview } from '../api.ts';
import { useAsync } from '../lib/useAsync.ts';
import { RECOMMENDED, type RecommendedStudy } from '../lib/recommended.ts';
import { ColorChip } from '../components/ui.tsx';
import type { Color } from '../../../shared/types.ts';

function ColorPicker({ value, onChange }: { value: Color; onChange: (c: Color) => void }) {
  return (
    <div className="segmented">
      <button className={value === 'white' ? 'active' : ''} onClick={() => onChange('white')}>♔ I play White</button>
      <button className={value === 'black' ? 'active' : ''} onClick={() => onChange('black')}>♚ I play Black</button>
    </div>
  );
}

const studyId = (url: string) => /study\/([A-Za-z0-9]{8})/.exec(url)?.[1] ?? null;

export default function ImportPage() {
  const navigate = useNavigate();
  const reps = useAsync(api.repertoires, []);
  const [tab, setTab] = useState<'lichess' | 'pgn'>('lichess');
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState<StudyPreview | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const [color, setColor] = useState<Color>('white');
  const [pgn, setPgn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const imported = new Set((reps.data ?? []).map((r) => r.sourceUrl && studyId(r.sourceUrl)).filter(Boolean));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const loadPreview = (link: string, rec?: RecommendedStudy) => run(async () => {
    setPreview(null);
    const p = await api.lichessPreview(link);
    setPreview(p);
    setName(p.name);
    setColor(rec?.color ?? p.suggestedColor);
    const keys = new Set(p.chapters.map((c) => c.key));
    const pre = rec ? rec.chapters.filter((k) => keys.has(k)) : [];
    // Fall back to the heuristic if the study changed and none of the curated chapters exist anymore.
    setSelected(new Set(pre.length ? pre : p.chapters.filter((c) => c.suggested).map((c) => c.key)));
  });

  const pickRecommended = (rec: RecommendedStudy) => {
    setTab('lichess');
    setUrl(rec.url);
    void loadPreview(rec.url, rec);
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  };

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key); else next.add(key);
    setSelected(next);
  };

  const done = (out: { id: number; warnings: string[] }) => {
    if (out.warnings.length) {
      setWarnings(out.warnings);
      setTimeout(() => navigate(`/rep/${out.id}`), 2500);
    } else navigate(`/rep/${out.id}`);
  };

  const importLichess = () => run(async () => done(await api.lichessImport(url, color, name, [...selected])));
  const importPgn = () => run(async () => done(await api.importPgn(name || 'My repertoire', color, pgn)));

  const selectedChapters = preview?.chapters.filter((c) => selected.has(c.key)) ?? [];
  const selectedMoves = selectedChapters.reduce((s, c) => s + c.moves, 0);

  return (
    <div className="page narrow">
      <h1>Import a repertoire</h1>
      <p className="muted">
        Every chapter becomes a set of lines to train. Comments in the study become the explanations you see while learning,
        and Lichess arrows and square highlights are shown on the board. Moves the study marks with ?, ?? or ?! are shown
        in Explore but never quizzed.
      </p>

      <section>
        <h2>Recommended studies</h2>
        <div className="rec-grid">
          {RECOMMENDED.map((r) => {
            const done = imported.has(studyId(r.url));
            return (
              <div key={r.url} className="card rec-card">
                <div className="row gap">
                  <ColorChip color={r.color} />
                  <div className="grow">
                    <h3>{r.title}</h3>
                    <div className="muted small">{r.opening} · by {r.author} · {r.level}</div>
                  </div>
                </div>
                <p className="muted small">{r.note}</p>
                <div className="row gap">
                  <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => pickRecommended(r)}>
                    {done ? 'Import again…' : 'Choose chapters…'}
                  </button>
                  <a className="small" href={r.url} target="_blank" rel="noreferrer">View on Lichess ↗</a>
                  {done && <span className="tag tag-good">imported</span>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="tabs">
        <button className={tab === 'lichess' ? 'active' : ''} onClick={() => setTab('lichess')}>Lichess study</button>
        <button className={tab === 'pgn' ? 'active' : ''} onClick={() => setTab('pgn')}>Paste PGN</button>
      </div>

      <div className="card form">
        {tab === 'lichess' ? (
          <>
            <label>Study link</label>
            <div className="row gap">
              <input
                className="grow"
                placeholder="https://lichess.org/study/abcd1234"
                value={url}
                onChange={(e) => { setUrl(e.target.value); setPreview(null); }}
                onKeyDown={(e) => e.key === 'Enter' && loadPreview(url)}
              />
              <button className="btn btn-secondary" disabled={busy || !url} onClick={() => loadPreview(url)}>{busy && !preview ? 'Loading…' : 'Load'}</button>
            </div>
            <p className="muted small">
              The study must be public or unlisted. A link to a single chapter imports only that chapter.
            </p>
            {preview && (
              <>
                <div className="preview">
                  <b>{preview.name}</b>{preview.author && <> · by {preview.author}</>} · {preview.chapters.length} chapters
                </div>
                <label>Name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} />
                <label>Your side</label>
                <ColorPicker value={color} onChange={setColor} />
                <div className="row between">
                  <label>Chapters ({selected.size} selected · {selectedMoves} moves)</label>
                  <div className="row gap">
                    <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set(preview.chapters.filter((c) => c.suggested).map((c) => c.key)))}>Suggested</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set(preview.chapters.map((c) => c.key)))}>All</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>None</button>
                  </div>
                </div>
                <div className="chapter-pick">
                  {preview.chapters.map((c) => (
                    <label key={c.key} className={`chapter-row${selected.has(c.key) ? ' on' : ''}`}>
                      <input type="checkbox" checked={selected.has(c.key)} onChange={() => toggle(c.key)} />
                      <span className="grow">
                        {c.name}
                        {!c.suggested && <span className="muted small"> · looks like a game or quiz</span>}
                      </span>
                      <span className="muted small chapter-meta">
                        {c.moves} moves · {c.lines} line{c.lines === 1 ? '' : 's'} · {c.commentPct}% explained{c.customStart ? ' · from a position' : ''}
                      </span>
                    </label>
                  ))}
                </div>
                <button className="btn btn-primary btn-lg" disabled={busy || selected.size === 0} onClick={importLichess}>
                  {busy ? 'Importing…' : `Import ${selected.size} chapter${selected.size === 1 ? '' : 's'}`}
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <label>Name</label>
            <input value={name} placeholder="e.g. My Sicilian" onChange={(e) => setName(e.target.value)} />
            <label>Your side</label>
            <ColorPicker value={color} onChange={setColor} />
            <label>PGN (several games = several chapters; variations and {'{comments}'} are kept)</label>
            <textarea rows={12} value={pgn} onChange={(e) => setPgn(e.target.value)} placeholder={'[Event "My line"]\n\n1. e4 { Why I play this } e5 2. Nf3 Nc6 (2... d6 3. d4) 3. Bc4 *'} />
            <button className="btn btn-primary btn-lg" disabled={busy || !pgn.trim()} onClick={importPgn}>
              {busy ? 'Importing…' : 'Import PGN'}
            </button>
          </>
        )}
        {error && <div className="error">{error}</div>}
        {warnings.length > 0 && (
          <div className="notice">
            Imported with {warnings.length} warning(s); some variations were skipped:
            <ul>{warnings.slice(0, 5).map((w, i) => <li key={i}>{w}</li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}
