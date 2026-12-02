import type { ReactNode } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import type { AppState, AppActions } from '../../App';
import LogoMark from '../../components/LogoMark';

interface Props {
  state: AppState;
  actions: AppActions;
  children: ReactNode;
}

export default function AdminLayout({ state, actions, children }: Props) {
  const { view, currentUser, theme } = state;
  const { navigate, logout, toggleTheme } = actions;

  const navItems = [
    { id: 'admin-dashboard' as const, label: 'Dashboard e Informes' },
    { id: 'admin-products' as const, label: 'Productos y Promociones' },
    { id: 'admin-users' as const, label: 'Usuarios y Roles' },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 bg-[var(--bg-deep)] border-b lg:border-b-0 lg:border-r border-[var(--border-color)] flex flex-col justify-between shrink-0">
        <div>
          <div className="p-5 border-b border-[var(--border-color)] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate('catalog')}
              className="flex items-center gap-2.5 text-left cursor-pointer"
            >
              <LogoMark />
              <div className="leading-none">
                <p className="font-['Barlow_Condensed',sans-serif] font-black text-lg uppercase tracking-wider text-[var(--text-primary)]">
                  BIKE STORE
                </p>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--brand-text)]">
                  Panel Admin
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--brand-text)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              aria-label="Cambiar tema"
            >
              {theme === 'dark' ? '☀' : '☾'}
            </button>
          </div>

          <LayoutGroup id="admin-sidebar-nav">
            <nav className="p-3 flex lg:flex-col gap-1.5 overflow-x-auto" aria-label="Menú administrador">
              {navItems.map((item) => {
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`relative px-4 py-2.5 rounded-xl text-sm font-semibold text-left whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'text-[#0B0D0E]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="admin-nav-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-xl bg-[var(--brand-action)]"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </LayoutGroup>
        </div>

        <div className="p-4 border-t border-[var(--border-color)] space-y-3">
          {currentUser && (
            <div className="text-xs">
              <p className="font-semibold text-[var(--text-primary)] truncate">
                {currentUser.name}
              </p>
              <p className="text-[var(--text-muted)] truncate">{currentUser.email}</p>
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('catalog')}
              className="flex-1 px-3 py-2 border border-[var(--border-color)] hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--text-primary)] rounded-xl cursor-pointer"
            >
              Ver tienda
            </button>
            <button
              type="button"
              onClick={logout}
              className="px-3 py-2 border border-[var(--border-color)] hover:bg-red-500/10 hover:text-red-400 text-xs font-semibold text-[var(--text-secondary)] rounded-xl cursor-pointer"
            >
              Salir
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-8 overflow-x-clip">
        <AnimatePresence mode="wait">
          <motion.div
            key={view}
            layout="position"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{
              layout: { duration: 0.35, ease: [0.16, 1, 0.3, 1] },
              y: { type: 'spring', stiffness: 280, damping: 28 },
              opacity: { duration: 0.2 },
            }}
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
