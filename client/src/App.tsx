import { NavLink, Route, Routes } from 'react-router-dom';
import Dashboard from './pages/Dashboard.tsx';
import RepertoirePage from './pages/Repertoire.tsx';
import Train from './pages/Train.tsx';
import Explore from './pages/Explore.tsx';
import Play from './pages/Play.tsx';
import ImportPage from './pages/Import.tsx';

const NAV = [
  { to: '/', label: 'Home', icon: '⌂', end: true },
  { to: '/play', label: 'Play', icon: '♟' },
  { to: '/import', label: 'Import', icon: '⤓' },
];

export default function App() {
  return (
    <div className="app">
      <aside className="sidebar">
        <NavLink to="/" className="logo">
          <span className="logo-icon">♞</span>
          <span className="logo-text">Chess Trainer</span>
        </NavLink>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
              <span className="nav-icon">{n.icon}</span>
              <span className="nav-label">{n.label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>
      <main className="main">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/rep/:id" element={<RepertoirePage />} />
          <Route path="/train/:id" element={<Train />} />
          <Route path="/explore/:id" element={<Explore />} />
          <Route path="/play" element={<Play />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="*" element={<div className="page"><h1>Not found</h1></div>} />
        </Routes>
      </main>
    </div>
  );
}
