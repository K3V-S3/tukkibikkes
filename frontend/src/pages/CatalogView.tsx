import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import type { AppState, AppActions } from '../App';
import type { Product } from '../types';
import { formatCOP } from '../utils/currency';
import { matchesProductSearch } from '../utils/search';
import { isValidEmail } from '../utils/emailValidation';
import { isPromotionActive, resolveProductPricing } from '../utils/promotions';
import { getProductImageClass, getProductImages } from '../utils/catalogImages';
import { smoothScrollToElement } from '../utils/smoothScroll';
import { useScrollReveal } from '../hooks/useScrollReveal';

interface Props {
  state: AppState;
  actions: AppActions;
}

const CATEGORIES = [
  { key: 'All', label: 'Todos' },
  { key: 'Mountain', label: 'Montaña' },
  { key: 'Road', label: 'Ruta' },
  { key: 'Electric', label: 'Eléctricas' },
  { key: 'Urban', label: 'Urbanas' },
  { key: 'Components', label: 'Componentes' },
  { key: 'Clothing', label: 'Indumentaria' },
  { key: 'Accessories', label: 'Accesorios' },
];

const CATEGORY_LABEL_MAP: Record<string, string> = {
  Mountain: 'Montaña',
  Road: 'Ruta',
  Electric: 'Eléctricas',
  Urban: 'Urbanas',
  Components: 'Componentes',
  Clothing: 'Indumentaria',
  Accessories: 'Accesorios',
};

const PAGE_SIZE = 8;

export default function CatalogView({ state, actions }: Props) {
  const { products, currentUser } = state;
  const { navigate, addToCart, submitContact } = actions;

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedBrand, setSelectedBrand] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [minPriceInput, setMinPriceInput] = useState('');
  const [maxPriceInput, setMaxPriceInput] = useState('');
  const [sortBy, setSortBy] = useState<'featured' | 'newest' | 'price-asc' | 'price-desc' | 'name'>('featured');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [cardNotice, setCardNotice] = useState<{ id: string; text: string; isError: boolean } | null>(null);
  const [cardImageIndex, setCardImageIndex] = useState<Record<string, number>>({});
  const heroBgRef = useRef<HTMLDivElement | null>(null);
  const heroContentRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    let rafId = 0;
    const applyParallax = () => {
      rafId = 0;
      const y = Math.min(480, Math.max(0, window.scrollY || 0));
      if (heroBgRef.current) {
        heroBgRef.current.style.transform = `translate3d(0, ${(y * 0.22).toFixed(1)}px, 0)`;
      }
      if (heroContentRef.current) {
        heroContentRef.current.style.transform = `translate3d(0, ${(y * 0.08).toFixed(1)}px, 0)`;
        heroContentRef.current.style.opacity = `${Math.max(0.25, 1 - y / 580).toFixed(3)}`;
      }
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(applyParallax);
    };
    applyParallax();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  // Contact form state (HU18)
  const [contactName, setContactName] = useState(currentUser?.name || '');
  const [contactEmail, setContactEmail] = useState(currentUser?.email || '');
  const [contactMessage, setContactMessage] = useState('');
  const [contactStatus, setContactStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [contactLoading, setContactLoading] = useState(false);

  const activeProducts = useMemo(
    () => products.filter((p) => p.active).map((p) => resolveProductPricing(p)),
    [products],
  );

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    activeProducts.forEach((p) => {
      if (p.brand) set.add(p.brand);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [activeProducts]);

  const parsedMinPrice = useMemo(() => {
    const clean = minPriceInput.trim();
    if (!clean) return null;
    if (!/^\d+$/.test(clean)) return NaN;
    return Number(clean);
  }, [minPriceInput]);

  const parsedMaxPrice = useMemo(() => {
    const clean = maxPriceInput.trim();
    if (!clean) return null;
    if (!/^\d+$/.test(clean)) return NaN;
    return Number(clean);
  }, [maxPriceInput]);

  const priceInputWarning =
    Number.isNaN(parsedMinPrice) || Number.isNaN(parsedMaxPrice)
      ? 'Ingresa solo valores numéricos en el rango de precio para filtrar.'
      : parsedMinPrice !== null &&
          parsedMaxPrice !== null &&
          parsedMinPrice > parsedMaxPrice
        ? 'El precio mínimo no puede superar al precio máximo.'
        : null;

  const filteredProducts = useMemo(() => {
    const list = activeProducts.filter((p) => {
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (selectedBrand !== 'All' && p.brand !== selectedBrand) return false;
      if (searchQuery && !matchesProductSearch(p, searchQuery)) return false;

      if (parsedMinPrice !== null && !Number.isNaN(parsedMinPrice) && p.price < parsedMinPrice) {
        return false;
      }
      if (parsedMaxPrice !== null && !Number.isNaN(parsedMaxPrice) && p.price > parsedMaxPrice) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price-asc') return a.price - b.price;
      if (sortBy === 'price-desc') return b.price - a.price;
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'es');
      if (sortBy === 'newest') {
        const dateA = a.createdAt || '';
        const dateB = b.createdAt || '';
        if (dateA !== dateB) return dateB.localeCompare(dateA);
        return b.id.localeCompare(a.id);
      }
      return b.sold - a.sold;
    });
  }, [activeProducts, selectedCategory, selectedBrand, searchQuery, parsedMinPrice, parsedMaxPrice, sortBy]);

  const visibleProducts = filteredProducts.slice(0, visibleCount);
  const hasMoreProducts = filteredProducts.length > visibleCount;

  useScrollReveal([
    visibleProducts.length,
    selectedCategory,
    selectedBrand,
    searchQuery,
    sortBy,
  ]);

  const resetFilters = () => {
    setSelectedCategory('All');
    setSelectedBrand('All');
    setSearchQuery('');
    setMinPriceInput('');
    setMaxPriceInput('');
    setSortBy('featured');
    setVisibleCount(PAGE_SIZE);
  };

  const handleQuickAdd = (e: React.MouseEvent, product: Product) => {
    e.stopPropagation();
    const res = addToCart(product, 1);
    if (res.ok) {
      setCardNotice({ id: product.id, text: 'Agregado al carrito', isError: false });
    } else {
      setCardNotice({ id: product.id, text: res.error || 'No disponible', isError: true });
    }
    window.setTimeout(() => {
      setCardNotice((prev) => (prev?.id === product.id ? null : prev));
    }, 2400);
  };

  const stepCardImage = (
    e: React.MouseEvent,
    productId: string,
    totalImages: number,
    delta: number,
  ) => {
    e.stopPropagation();
    if (totalImages <= 1) return;
    setCardImageIndex((prev) => {
      const current = prev[productId] ?? 0;
      const next = (current + delta + totalImages) % totalImages;
      return { ...prev, [productId]: next };
    });
  };

  const selectCardImage = (e: React.MouseEvent, productId: string, idx: number) => {
    e.stopPropagation();
    setCardImageIndex((prev) => ({ ...prev, [productId]: idx }));
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactStatus(null);
    const cleanName = contactName.trim();
    const cleanEmail = contactEmail.trim().toLowerCase();
    const cleanMsg = contactMessage.trim();

    if (cleanName.length < 2) {
      setContactStatus({ ok: false, text: 'Ingresa tu nombre completo.' });
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setContactStatus({ ok: false, text: 'Ingresa un correo electrónico válido.' });
      return;
    }
    if (cleanMsg.length < 10) {
      setContactStatus({
        ok: false,
        text: 'El mensaje debe contener al menos 10 caracteres.',
      });
      return;
    }

    setContactLoading(true);
    const res = await submitContact(cleanName, cleanEmail, cleanMsg);
    setContactLoading(false);

    if (res.ok) {
      setContactMessage('');
      setContactStatus({
        ok: true,
        text: res.message || 'Mensaje enviado correctamente',
      });
    } else {
      // Preserve form values on failure (HU18 Escenario 4)
      setContactStatus({
        ok: false,
        text: res.error || 'No se pudo enviar el mensaje. Tus datos se conservaron.',
      });
    }
  };

  const scrollToSection = (id: string) => {
    smoothScrollToElement(id, 68, 900);
  };

  return (
    <div>
      {/* Hero Banner */}
      <section
        id="inicio"
        className="relative min-h-[70vh] flex items-center overflow-hidden bg-[var(--hero-bg)]"
      >
        <div
          ref={heroBgRef}
          className="absolute inset-0 will-change-transform"
        >
          <img
            src="/images/hero-cyclist.jpg"
            alt="Ciclismo Bike Store TUKI BIKES"
            referrerPolicy="no-referrer"
            className="animate-hero-drift w-full h-full object-cover object-center opacity-50"
          />
        </div>
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(95deg, rgb(8 9 9 / 0.92) 0%, rgb(8 9 9 / 0.65) 55%, rgb(8 9 9 / 0.25) 100%)',
          }}
        />
        <div
          ref={heroContentRef}
          className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28 w-full will-change-transform"
        >
          <div className="max-w-2xl">
            <p className="animate-fade-up text-[var(--brand-text)] text-xs font-bold tracking-[0.25em] uppercase mb-3">
              Bike Store · TUKI BIKES Colombia
            </p>
            <h1 className="animate-fade-up animate-delay-1 font-['Barlow_Condensed',sans-serif] font-black text-5xl sm:text-7xl uppercase text-white tracking-tight leading-[0.95] mb-5">
              Bicicletas, componentes e indumentaria para cada ruta
            </h1>
            <p className="animate-fade-up animate-delay-2 text-white/80 text-base sm:text-lg max-w-xl mb-8 leading-relaxed">
              Equípate para montaña, carretera o ciudad con inventario verificado en tiempo real, promociones vigentes y despacho nacional garantizado.
            </p>
            <div className="animate-fade-up animate-delay-3 flex flex-wrap items-center gap-3">
              <button
                onClick={() => scrollToSection('catalogo')}
                className="px-7 py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] active:scale-95 text-[#0B0D0E] font-bold text-sm uppercase tracking-wider rounded-xl transition-all duration-200 cursor-pointer shadow-lg shadow-[var(--brand-action)]/15"
              >
                Explorar catálogo
              </button>
              <button
                onClick={() => scrollToSection('contacto')}
                className="px-7 py-3.5 bg-white/10 hover:bg-white/20 active:scale-95 text-white border border-white/20 font-semibold text-sm uppercase tracking-wider rounded-xl transition-all duration-200 cursor-pointer backdrop-blur-sm"
              >
                Contáctanos
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Catalog Section */}
      <section id="catalogo" className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-18">
        <div data-scroll-reveal="" className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <span className="text-[var(--brand-text)] text-xs font-bold uppercase tracking-[0.2em]">
              Catálogo disponible
            </span>
            <h2 className="font-['Barlow_Condensed',sans-serif] font-black text-3xl sm:text-5xl uppercase text-[var(--text-primary)] mt-1">
              Encuentra tu equipo
            </h2>
          </div>
          <p className="tabular-nums text-xs sm:text-sm text-[var(--text-secondary)]">
            {filteredProducts.length} {filteredProducts.length === 1 ? 'producto' : 'productos'} disponibles
          </p>
        </div>

        {/* Category Strip */}
        <LayoutGroup id="catalog-category-tabs">
          <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-5">
            {CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.key;
              return (
                <button
                  key={cat.key}
                  onClick={() => {
                    setSelectedCategory(cat.key);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={`relative px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors duration-200 active:scale-95 cursor-pointer ${
                    active
                      ? 'text-[#0B0D0E]'
                      : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] border border-[var(--border-color)] hover:border-[var(--brand-action)]/40 hover:text-[var(--text-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="catalog-category-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-lg bg-[var(--brand-action)] shadow-sm"
                    />
                  )}
                  <span className="relative z-10">{cat.label}</span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>

        {/* Search, Brand, Price Range & Sort Bar */}
        <div data-scroll-reveal="" className="grid grid-cols-1 md:grid-cols-12 gap-3 mb-6 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-4">
          <div className="md:col-span-4 relative">
            <label htmlFor="catalog-search" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Buscar
            </label>
            <input
              id="catalog-search"
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Nombre, marca, categoría o material..."
              className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-action)]/50"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="brand-filter" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Marca
            </label>
            <select
              id="brand-filter"
              value={selectedBrand}
              onChange={(e) => {
                setSelectedBrand(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              className="w-full px-3 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-action)]/50"
            >
              <option value="All">Todas</option>
              {availableBrands.map((brand) => (
                <option key={brand} value={brand}>
                  {brand}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="min-price" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                Precio mín. (COP)
              </label>
              <input
                id="min-price"
                type="text"
                inputMode="numeric"
                value={minPriceInput}
                onChange={(e) => {
                  setMinPriceInput(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                placeholder="0"
                className="tabular-nums w-full px-3 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-action)]/50"
              />
            </div>
            <div>
              <label htmlFor="max-price" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                Precio máx. (COP)
              </label>
              <input
                id="max-price"
                type="text"
                inputMode="numeric"
                value={maxPriceInput}
                onChange={(e) => {
                  setMaxPriceInput(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                placeholder="Sin límite"
                className="tabular-nums w-full px-3 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-action)]/50"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="sort-select" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Ordenar por
            </label>
            <select
              id="sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="w-full px-3 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-action)]/50"
            >
              <option value="featured">Más vendidos</option>
              <option value="newest">Más recientes</option>
              <option value="price-asc">Precio: menor a mayor</option>
              <option value="price-desc">Precio: mayor a menor</option>
              <option value="name">Nombre A–Z</option>
            </select>
          </div>
        </div>

        {priceInputWarning && (
          <div className="mb-6 p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center justify-between gap-3">
            <p className="text-amber-300 text-xs">{priceInputWarning}</p>
            <button
              type="button"
              onClick={() => {
                setMinPriceInput('');
                setMaxPriceInput('');
              }}
              className="text-xs font-semibold text-amber-300 underline cursor-pointer"
            >
              Limpiar precios
            </button>
          </div>
        )}

        {/* Product Grid */}
        {visibleProducts.length === 0 ? (
          <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl py-16 px-6 text-center">
            <p className="text-[var(--text-primary)] font-semibold text-lg mb-2">
              No se encontraron productos con los filtros seleccionados
            </p>
            <p className="text-[var(--text-secondary)] text-sm mb-6">
              Prueba ajustando la categoría, marca o rango de precio.
            </p>
            <button
              onClick={resetFilters}
              className="px-6 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm rounded-xl transition-colors cursor-pointer"
            >
              Limpiar filtros
            </button>
          </div>
        ) : (
          <>
            <motion.div
              layout
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"
            >
              <AnimatePresence mode="popLayout">
              {visibleProducts.map((product, index) => {
                const hasPromo =
                  isPromotionActive(product) ||
                  (typeof product.originalPrice === 'number' &&
                    product.originalPrice > product.price);
                const discountPct =
                  hasPromo && product.originalPrice && product.originalPrice > product.price
                    ? Math.round(
                        ((product.originalPrice - product.price) / product.originalPrice) * 100,
                      )
                    : 0;
                const categoryName = CATEGORY_LABEL_MAP[product.category] || product.category;
                const outOfStock = product.stock <= 0;
                const notice = cardNotice?.id === product.id ? cardNotice : null;
                const cardImages = getProductImages(product.imageUrl, product.additionalImageUrls);
                const activeIdx = cardImages.length > 0 ? (cardImageIndex[product.id] ?? 0) % cardImages.length : 0;
                const activeCardImg = cardImages[activeIdx] || product.imageUrl;

                return (
                  <motion.div
                    key={product.id}
                    layout="position"
                    initial={{ opacity: 0, y: 20, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.94 }}
                    transition={{
                      layout: { duration: 0.36, ease: [0.16, 1, 0.3, 1] },
                      opacity: { duration: 0.24 },
                      y: { duration: 0.34, delay: Math.min(index % 4, 3) * 0.04, ease: [0.16, 1, 0.3, 1] },
                    }}
                    className="h-full"
                  >
                  <article
                    onClick={() => navigate('product-detail', product.id)}
                    className="card-fluid h-full group bg-[var(--bg-panel)] border border-[var(--border-color)] hover:border-[var(--brand-action)]/45 rounded-2xl overflow-hidden flex flex-col cursor-pointer"
                  >
                    <div className="product-image-frame relative h-52 w-full overflow-hidden">
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.img
                          key={activeCardImg}
                          src={activeCardImg}
                          alt={`${product.name} — vista ${activeIdx + 1}`}
                          referrerPolicy="no-referrer"
                          initial={{ opacity: 0.35, scale: 1.03 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0.25 }}
                          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                          className={`w-full h-full transition-transform duration-500 ease-out group-hover:scale-105 ${getProductImageClass(product.id, activeCardImg)}`}
                        />
                      </AnimatePresence>
                      {discountPct > 0 && (
                        <span className="tabular-nums absolute top-3 left-3 px-2 py-0.5 bg-[#0B0D0E] text-[var(--brand-action)] text-xs font-bold rounded">
                          -{discountPct}%
                        </span>
                      )}
                      {outOfStock && (
                        <span className="absolute top-3 right-3 px-2 py-0.5 bg-red-600 text-white text-xs font-semibold rounded">
                          Agotado
                        </span>
                      )}
                      {cardImages.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => stepCardImage(e, product.id, cardImages.length, -1)}
                            aria-label={`Foto anterior de ${product.name}`}
                            className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#0B0D0E]/70 hover:bg-[#0B0D0E] text-white flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all duration-200 active:scale-90 cursor-pointer"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => stepCardImage(e, product.id, cardImages.length, 1)}
                            aria-label={`Siguiente foto de ${product.name}`}
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#0B0D0E]/70 hover:bg-[#0B0D0E] text-white flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all duration-200 active:scale-90 cursor-pointer"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                            </svg>
                          </button>
                          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2 py-1 rounded-full bg-[#0B0D0E]/65 backdrop-blur-xs">
                            {cardImages.map((imgUrl, idx) => (
                              <button
                                key={`${imgUrl}-${idx}`}
                                type="button"
                                onClick={(e) => selectCardImage(e, product.id, idx)}
                                aria-label={`Ver foto ${idx + 1} de ${product.name}`}
                                className={`h-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                                  idx === activeIdx
                                    ? 'w-4 bg-[var(--brand-action)]'
                                    : 'w-1.5 bg-white/60 hover:bg-white'
                                }`}
                              />
                            ))}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          {categoryName} · {product.brand}
                        </p>
                        <h3 className="font-semibold text-[var(--text-primary)] text-base leading-snug mt-1 line-clamp-2 group-hover:text-[var(--brand-text)] transition-colors">
                          {product.name}
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-1">
                          {product.material}
                        </p>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] mb-2">
                          <span className="tabular-nums">
                            ★ {product.rating.toFixed(1)} ({product.reviews})
                          </span>
                          <span
                            className={`tabular-nums font-medium ${
                              outOfStock
                                ? 'text-red-400'
                                : product.stock <= product.stockMinimo
                                  ? 'text-amber-400'
                                  : 'text-emerald-400'
                            }`}
                          >
                            {outOfStock
                              ? 'Sin stock'
                              : product.stock <= product.stockMinimo
                                ? `Últimas ${product.stock}`
                                : `${product.stock} disp.`}
                          </span>
                        </div>

                        <div className="flex items-end justify-between gap-2 pt-2 border-t border-[var(--border-color)]">
                          <div>
                            {hasPromo && product.originalPrice && (
                              <p className="tabular-nums text-xs text-[var(--text-muted)] line-through">
                                {formatCOP(product.originalPrice)}
                              </p>
                            )}
                            <p className="tabular-nums font-bold text-lg text-[var(--text-primary)] leading-tight">
                              {formatCOP(product.price)}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={outOfStock}
                            onClick={(e) => handleQuickAdd(e, product)}
                            aria-label={`Agregar ${product.name} al carrito`}
                            className="w-9 h-9 rounded-xl bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] active:scale-90 text-[#0B0D0E] font-bold flex items-center justify-center transition-all duration-200 disabled:bg-[#2B3032] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed cursor-pointer shrink-0"
                          >
                            +
                          </button>
                        </div>

                        {notice && (
                          <p
                            className={`animate-toast-pop mt-2 text-xs font-medium ${
                              notice.isError ? 'text-red-400' : 'text-[var(--brand-text)]'
                            }`}
                          >
                            {notice.text}
                          </p>
                        )}
                      </div>
                    </div>
                  </article>
                  </motion.div>
                );
              })}
              </AnimatePresence>
            </motion.div>

            {hasMoreProducts && (
              <div data-scroll-reveal="" className="mt-8 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  className="px-6 py-3 bg-[var(--bg-panel)] hover:bg-[var(--surface-strong)] active:scale-95 border border-[var(--border-color)] text-[var(--text-primary)] font-semibold text-sm rounded-xl transition-all duration-200 cursor-pointer"
                >
                  Ver más productos ({filteredProducts.length - visibleProducts.length} restantes)
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Nosotros */}
      <section id="nosotros" className="bg-[var(--bg-deep)] border-y border-[var(--border-color)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
          <div data-scroll-reveal="left" className="group rounded-2xl overflow-hidden border border-[var(--border-color)] h-80 sm:h-96">
            <img
              src="/images/workshop-store.jpg"
              alt="Tienda Bike Store TUKI BIKES"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
            />
          </div>
          <div data-scroll-reveal="right">
            <span className="text-[var(--brand-text)] text-xs font-bold uppercase tracking-[0.2em]">
              Sobre nosotros
            </span>
            <h2 className="font-['Barlow_Condensed',sans-serif] font-black text-3xl sm:text-5xl uppercase text-[var(--text-primary)] mt-1 mb-4">
              Pasión técnica por el ciclismo colombiano
            </h2>
            <p className="text-[var(--text-secondary)] text-sm sm:text-base leading-relaxed mb-4">
              En <strong className="text-[var(--text-primary)]">Bike Store · TUKI BIKES</strong> reunimos bicicletas de montaña, ruta, movilidad urbana y asistencia eléctrica junto con componentes originales e indumentaria técnica seleccionada para las exigencias de nuestra geografía.
            </p>
            <p className="text-[var(--text-secondary)] text-sm sm:text-base leading-relaxed mb-6">
              Cada producto cuenta con control real de inventario, ficha detallada de materiales y seguimiento transparente desde tu carrito hasta la confirmación de envío en todo el país.
            </p>
            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-[var(--border-color)]">
              <div className="transition-transform duration-300 hover:-translate-y-0.5">
                <p className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-2xl text-[var(--brand-text)]">
                  100%
                </p>
                <p className="text-xs text-[var(--text-secondary)]">Garantía de origen</p>
              </div>
              <div className="transition-transform duration-300 hover:-translate-y-0.5">
                <p className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-2xl text-[var(--brand-text)]">
                  7
                </p>
                <p className="text-xs text-[var(--text-secondary)]">Líneas especializadas</p>
              </div>
              <div className="transition-transform duration-300 hover:-translate-y-0.5">
                <p className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-2xl text-[var(--brand-text)]">
                  COP
                </p>
                <p className="text-xs text-[var(--text-secondary)]">Envío nacional gratis</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Contacto (HU18) */}
      <section id="contacto" className="bg-[var(--bg-deep)] border-t border-[var(--border-color)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div data-scroll-reveal="left" className="lg:col-span-5">
            <span className="text-[var(--brand-text)] text-xs font-bold uppercase tracking-[0.2em]">
              Atención al cliente
            </span>
            <h2 className="font-['Barlow_Condensed',sans-serif] font-black text-3xl sm:text-5xl uppercase text-[var(--text-primary)] mt-1 mb-4">
              Contacto directo
            </h2>
            <p className="text-[var(--text-secondary)] text-sm leading-relaxed mb-6">
              ¿Tienes dudas sobre tallas de marco, compatibilidad de componentes, pedidos o envíos? Envíanos tu mensaje y nuestro equipo te responderá por correo.
            </p>
            <div className="space-y-3 text-sm text-[var(--text-secondary)]">
              <p>
                <strong className="text-[var(--text-primary)]">Correo:</strong> soporte@tukibikes.com
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">Cobertura:</strong> Despachos nacionales en Colombia
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">Horario:</strong> Lunes a Sábado, 8:30 a.m. – 6:30 p.m.
              </p>
            </div>
          </div>

          <form
            data-scroll-reveal="right"
            onSubmit={handleContactSubmit}
            className="lg:col-span-7 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Nombre completo
                </label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Tu nombre"
                  className="w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Correo electrónico
                </label>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  className="w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                Mensaje (mínimo 10 caracteres)
              </label>
              <textarea
                rows={4}
                maxLength={1000}
                value={contactMessage}
                onChange={(e) => setContactMessage(e.target.value)}
                placeholder="Cuéntanos en qué podemos ayudarte..."
                className="w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-action)]/50 resize-none"
              />
            </div>

            {contactStatus && (
              <div
                className={`p-3 rounded-xl text-xs border ${
                  contactStatus.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    : 'bg-red-500/10 border-red-500/30 text-red-400'
                }`}
                role="status"
              >
                {contactStatus.text}
              </div>
            )}

            <button
              type="submit"
              disabled={contactLoading}
              className="px-6 py-3 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
            >
              {contactLoading ? 'Enviando mensaje...' : 'Enviar mensaje'}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
