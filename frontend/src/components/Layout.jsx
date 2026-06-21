import { Link, useLocation } from 'react-router-dom';

const nav = [
  { path: '/', label: 'Tableau de bord', icon: '📊' },
  { path: '/new', label: 'Nouvelle offre', icon: '➕' },
  { path: '/prices', label: 'Liste de prix', icon: '💰' },
  { path: '/clients', label: 'Clients', icon: '👥' },
];

export default function Layout({ children }) {
  const { pathname } = useLocation();

  return (
    <div className="min-h-screen flex">
      <aside className="w-56 bg-bwt-blue text-white flex flex-col">
        <div className="p-4 border-b border-white/20">
          <h1 className="text-xl font-bold tracking-wide">BWT Offres</h1>
          <p className="text-xs text-blue-200 mt-1">Pharma & Biotech</p>
        </div>
        <nav className="flex-1 py-4">
          {nav.map(n => (
            <Link
              key={n.path}
              to={n.path}
              className={`flex items-center gap-3 px-4 py-3 text-sm transition-colors ${
                pathname === n.path ? 'bg-white/20 font-semibold' : 'hover:bg-white/10'
              }`}
            >
              <span>{n.icon}</span> {n.label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="flex-1 p-6 overflow-auto">{children}</main>
    </div>
  );
}
