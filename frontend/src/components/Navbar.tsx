import { useEffect, useRef, useState } from 'react';
import type { AppState, AppActions } from '../App';
import LogoMark from './LogoMark';
import { getUserInitials } from '../utils/normalizeUser';
import { smoothScrollToElement } from '../utils/smoothScroll';

interface Props {
  state: AppState;
  actions: AppActions;
}

export default function Navbar({ state, actions }: Props) {
  const { cart, currentUser, view, theme } = state;
  const { navigate, logout, toggleTheme } = actions;
  const cartCount = (Array.isArray(cart) ? cart : []).reduce(
    (sum, item) => sum + (item?.quantity || 0),
    0,
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    const updateScroll = () => {
      rafId = 0;
      const y = window.scrollY || 0;
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const nextScrolled = y > 12;
      setIsScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled));
      if (progressBarRef.current) {
        const progress = Math.min(1, Math.max(0, y / max));
        progressBarRef.current.style.transform = `scaleX(${progress})`;
      }
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateScroll);
    };
    updateScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [view]);

  const navLinks = [
    { label: 'Inicio', id: 'inicio' },
    { label: 'Catálogo', id: 'catalogo' },
    { label: 'Nosotros', id: 'nosotros' },
    { label: 'Contacto', id: 'contacto' },
  ];

  const goToSection = (sectionId: string) => {
    setMobileMenuOpen(false);
    if (view !== 'catalog') {
      navigate('catalog', undefined, { skipScrollTop: true });
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          smoothScrollToElement(sectionId, 68, 900);
        });
      });
      return;
    }
    smoothScrollToElement(sectionId, 68, 900);
  };

  return (
    <header
      className={`sticky top-0 z-50 bg-[var(--bg-deep)]/95 backdrop-blur border-b border-[var(--border-color)] transition-shadow duration-300 ${
        isScrolled ? 'shadow-lg shadow-black/25' : ''
      }`}
    >
      <div
        ref={progressBarRef}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[var(--brand-action)]"
        style={{ transform: 'scaleX(0)' }}
      />
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-2 h-16">
        {/* Zone 1: Brand */}
        <button
          onClick={() => goToSection('inicio')}
          className="flex items-center gap-2.5 shrink-0 group cursor-pointer"
        >
          <LogoMark />
          <div className="flex flex-col items-start leading-none">
            <span className="whitespace-nowrap font-['Barlow_Condensed',sans-serif] font-black text-lg sm:text-xl tracking-wider sm:tracking-widest uppercase text-[var(--text-primary)] group-hover:text-[var(--brand-text)] transition-colors">
              BIKE STORE
            </span>
            <span className="text-[10px] tracking-[0.22em] uppercase text-[var(--text-muted)] font-semibold">
              TUKI BIKES
            </span>
          </div>
        </button>

        {/* Zone 2: Core Navigation */}
        <nav className="hidden lg:flex items-center gap-6" aria-label="Navegación principal">
          {navLinks.map((link) => (
            <button
              key={link.id}
              onClick={() => goToSection(link.id)}
              className="nav-link-fluid text-sm font-medium tracking-wide text-[var(--text-secondary)] hover:text-[var(--brand-text)] transition-colors duration-200 cursor-pointer"
            >
              {link.label}
            </button>
          ))}
          {currentUser?.role === 'admin' && (
            <button
              onClick={() => navigate('admin-dashboard')}
             className={`nav-link-fluid text-sm font-semibold tracking-wide transition-colors duration-200 cursor-pointer ${
            typeof view === 'string' && view.startsWith('admin-')
              ? 'text-[var(--brand-text)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--brand-text)]'
          }`}
            >
              Admin
            </button>
          )}
        </nav>

        {/* Zone 3: Theme, Cart, Account */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <button
            onClick={toggleTheme}
            className="p-1.5 sm:p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--brand-text)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
            aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            title={theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
          >
            {theme === 'dark' ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>

          <button
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="lg:hidden p-1.5 sm:p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
            aria-expanded={mobileMenuOpen}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              {mobileMenuOpen ? (
                <path d="M6 6l12 12M18 6L6 18" />
              ) : (
                <path d="M4 7h16M4 12h16M4 17h16" />
              )}
            </svg>
          </button>

          <button
            onClick={() => {
              setMobileMenuOpen(false);
              navigate('cart');
            }}
            className={`relative p-1.5 sm:p-2 transition-colors cursor-pointer ${
              view === 'cart'
                ? 'text-[var(--brand-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            aria-label={`Abrir carrito (${cartCount} productos)`}
            title="Carrito de compras"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 01-8 0" />
            </svg>
            {cartCount > 0 && (
              <span className="tabular-nums absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 bg-[var(--brand-action)] rounded-full text-[10px] font-bold flex items-center justify-center text-[#0B0D0E]">
                {cartCount}
              </span>
            )}
          </button>

          {currentUser ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                onClick={() => navigate('account')}
                className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-[var(--surface-subtle)] hover:bg-[var(--surface-strong)] rounded-lg transition-colors cursor-pointer"
                title="Mi cuenta"
              >
                <div className="w-6 h-6 bg-[var(--brand-action)]/20 rounded-full flex items-center justify-center">
                  <span className="text-[var(--brand-text)] text-xs font-bold">
                    {getUserInitials(currentUser.name)}
                  </span>
                </div>
                <span className="text-sm text-[var(--text-secondary)] max-w-[140px] truncate">
                  {currentUser.name || 'Mi cuenta'}
                </span>
              </button>
              <button
                onClick={() => navigate('account')}
                className="sm:hidden p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                aria-label="Mi cuenta"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 21a8 8 0 0 1 16 0" />
                </svg>
              </button>
              <button
                onClick={logout}
                className="text-xs sm:text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors px-1.5 sm:px-2 py-1 whitespace-nowrap cursor-pointer"
              >
                Salir
              </button>
            </div>
          ) : (
            <button
              onClick={() => navigate('login')}
              className="px-3 sm:px-4 py-1.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Ingresar
            </button>
          )}
        </div>

        {mobileMenuOpen && (
          <nav
            className="animate-toast-pop absolute top-16 left-4 right-4 lg:hidden bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl p-2 shadow-2xl"
            aria-label="Menú móvil"
          >
            {navLinks.map((link) => (
              <button
                key={link.id}
                onClick={() => goToSection(link.id)}
                className="w-full text-left px-4 py-3 rounded-lg text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition-all duration-200"
              >
                {link.label}
              </button>
            ))}
            {currentUser?.role === 'admin' && (
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('admin-dashboard');
                }}
                className="w-full text-left px-4 py-3 rounded-lg text-sm font-medium text-[var(--brand-text)] hover:bg-[var(--brand-action)]/10 transition-colors"
              >
                Panel administrativo
              </button>
            )}
          </nav>
        )}
      </div>
    </header>
  );
}
