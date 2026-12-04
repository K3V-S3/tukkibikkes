import { useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import type { AppState, AppActions } from '../App';
import type { Product } from '../types';
import { formatCOP } from '../utils/currency';
import { isPromotionActive, resolveProductPricing } from '../utils/promotions';
import { getProductImageClass, getProductImages } from '../utils/catalogImages';

interface Props {
  state: AppState;
  actions: AppActions;
  product?: Product | null;
}

const CATEGORY_LABEL_MAP: Record<string, string> = {
  Mountain: 'Montaña',
  Road: 'Ruta',
  Electric: 'Eléctricas',
  Urban: 'Urbanas',
  Components: 'Componentes',
  Clothing: 'Indumentaria',
  Accessories: 'Accesorios',
};

export default function ProductDetailView({ state, actions, product: productProp }: Props) {
  const safeProducts = Array.isArray(state?.products) ? state.products : [];
  const selectedProductId = state?.selectedProductId;
  const safeProductReviews = Array.isArray(state?.productReviews) ? state.productReviews : [];
  const currentUser = state?.currentUser ?? null;
  const { goBackFromProduct, addToCart, addProductReview, navigate } = actions;

  const rawProduct =
    productProp ?? safeProducts.find((p) => p && p.id === selectedProductId) ?? null;
  const [qty, setQty] = useState(1);
  const [cartFeedback, setCartFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);

  // Review state
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewSuccess, setReviewSuccess] = useState(false);

  if (!rawProduct) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-24 text-center">
        <p className="text-[var(--text-secondary)] mb-4">Producto no encontrado.</p>
        <button
          onClick={() => navigate('catalog')}
          className="px-6 py-3 bg-[var(--brand-action)] text-[#0B0D0E] font-bold rounded-xl cursor-pointer"
        >
          Volver al catálogo
        </button>
      </div>
    );
  }

  const product = resolveProductPricing(rawProduct);
  const hasPromo =
    isPromotionActive(rawProduct) ||
    (typeof product.originalPrice === 'number' && product.originalPrice > product.price);
  const discountPct =
    hasPromo && product.originalPrice && product.originalPrice > product.price
      ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
      : 0;

  const rawImages = getProductImages(product.imageUrl, product.additionalImageUrls);
  const images = Array.isArray(rawImages) ? rawImages : [];
  const activeIndex =
    selectedImage && images.includes(selectedImage) ? images.indexOf(selectedImage) : 0;
  const activeImg = images[activeIndex] || product.imageUrl || '';

  const stepImage = (delta: number) => {
    if (images.length <= 1) return;
    const nextIdx = (activeIndex + delta + images.length) % images.length;
    setSelectedImage(images[nextIdx]);
  };

  const reviews = safeProductReviews.filter((r) => r && r.productId === product.id);
  const stockCount = Number(product.stock) || 0;
  const stockMin = Number((product as { stockMinimo?: number }).stockMinimo) || 0;
  const ratingValue = Number(product.rating) || 0;
  const reviewsCount = Number(product.reviews) || reviews.length;
  const soldCount = Number(product.sold) || 0;
  const outOfStock = !product.active || stockCount <= 0;
  const maxBuyable = Math.max(1, Math.min(20, stockCount));

  const handleAddToCart = async () => {
    setCartFeedback(null);
    const result = await addToCart(product.id, qty);
    if (result?.ok) {
      setCartFeedback({
        ok: true,
        text: `Se agregaron ${qty} ${qty === 1 ? 'unidad' : 'unidades'} al carrito.`,
      });
    } else {
      setCartFeedback({
        ok: false,
        text: result?.error || 'No se pudo agregar al carrito.',
      });
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReviewError('');
    setReviewSuccess(false);
    if (!currentUser) {
      setReviewError('Inicia sesión para publicar una reseña.');
      return;
    }
    if (comment.trim().length < 5) {
      setReviewError('Escribe un comentario de al menos 5 caracteres.');
      return;
    }
    const ok = await addProductReview({
      productId: product.id,
      userId: currentUser.id,
      userName: currentUser.name,
      rating,
      comment: comment.trim(),
      media: [],
    });
    if (ok) {
      setComment('');
      setRating(5);
      setReviewSuccess(true);
    } else {
      setReviewError('No pudimos guardar tu reseña. Inténtalo nuevamente.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
      <button
        onClick={goBackFromProduct}
        className="flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm mb-8 transition-colors cursor-pointer"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
        Volver al catálogo
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Gallery */}
        <motion.div
          layout="position"
          initial={{ opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 space-y-3"
        >
          <div className="product-image-frame group relative h-80 sm:h-[440px] rounded-2xl border border-[var(--border-color)] overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.img
                key={activeImg}
                src={activeImg}
                alt={`${product.name} — vista ${activeIndex + 1}`}
                referrerPolicy="no-referrer"
                initial={{ opacity: 0.25, scale: 1.03 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0.2 }}
                transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
                className={`w-full h-full ${getProductImageClass(product.id, activeImg)}`}
              />
            </AnimatePresence>
            {discountPct > 0 && (
              <span className="tabular-nums absolute top-4 left-4 px-2.5 py-1 bg-[#0B0D0E] text-[var(--brand-action)] text-xs font-bold rounded">
                -{discountPct}% promoción
              </span>
            )}
            {images.length > 1 && (
              <>
                <span className="tabular-nums absolute top-4 right-4 px-2.5 py-1 bg-[#0B0D0E]/75 text-white text-xs font-semibold rounded backdrop-blur-sm">
                  {activeIndex + 1} / {images.length}
                </span>
                <button
                  type="button"
                  onClick={() => stepImage(-1)}
                  aria-label="Imagen anterior"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#0B0D0E]/75 hover:bg-[#0B0D0E] text-white flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer backdrop-blur-sm shadow-md"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => stepImage(1)}
                  aria-label="Imagen siguiente"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#0B0D0E]/75 hover:bg-[#0B0D0E] text-white flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer backdrop-blur-sm shadow-md"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </>
            )}
          </div>

          {images.length > 1 && (
            <LayoutGroup id="pdp-thumbnails">
              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                {images.map((url, idx) => {
                  const isActive = activeImg === url;
                  return (
                    <button
                      key={`${url}-${idx}`}
                      type="button"
                      onClick={() => setSelectedImage(url)}
                      aria-label={`Ver imagen ${idx + 1} de ${images.length}`}
                      className={`product-image-frame relative w-20 h-20 rounded-xl overflow-hidden border transition-all duration-200 active:scale-95 shrink-0 cursor-pointer ${
                        isActive
                          ? 'border-transparent shadow-sm opacity-100'
                          : 'border-[var(--border-color)] opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={url}
                        alt={`${product.name} ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className={`w-full h-full ${getProductImageClass(product.id, url)}`}
                      />
                      {isActive && (
                        <motion.span
                          layoutId="pdp-thumb-ring"
                          transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                          className="pointer-events-none absolute inset-0 rounded-xl border-2 border-[var(--brand-action)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </LayoutGroup>
          )}
        </motion.div>

        {/* Info & Purchase */}
        <motion.div
          layout="position"
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.42, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 space-y-6"
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--brand-text)]">
              {CATEGORY_LABEL_MAP[product.category] || product.category} · {product.brand}
            </p>
            <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl sm:text-5xl uppercase text-[var(--text-primary)] mt-1 leading-none">
              {product.name}
            </h1>
            <div className="flex flex-wrap items-center gap-4 mt-3 text-xs text-[var(--text-secondary)]">
              <span className="tabular-nums font-medium">
                ★ {ratingValue.toFixed(1)} ({reviewsCount} reseñas)
              </span>
              <span className="tabular-nums">· {soldCount} unidades vendidas</span>
              <span
                className={`tabular-nums font-semibold ${
                  outOfStock
                    ? 'text-red-400'
                    : stockCount <= stockMin
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                · {outOfStock ? 'Agotado' : `${stockCount} disponibles en inventario`}
              </span>
            </div>
          </div>

          <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
            {hasPromo && product.originalPrice && (
              <p className="tabular-nums text-sm text-[var(--text-muted)] line-through">
                Precio normal: {formatCOP(product.originalPrice)}
              </p>
            )}
            <p className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-4xl text-[var(--text-primary)]">
              {formatCOP(product.price)}
            </p>
            {isPromotionActive(rawProduct) && rawProduct.promoEndDate && (
              <p className="tabular-nums text-xs text-[var(--brand-text)] mt-1">
                Promoción vigente hasta el {rawProduct.promoEndDate}
              </p>
            )}
          </div>

          <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
            {product.description}
          </p>

          {/* Material / Composition highlighted (HU05 & Diccionario de Datos) */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Material / Composición
            </span>
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {product.material || 'No especificado'}
            </span>
          </div>

          {/* Quantity + Add to cart */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center border border-[var(--border-color)] bg-[var(--bg-panel)] rounded-xl">
                <button
                  type="button"
                  disabled={outOfStock || qty <= 1}
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="px-4 py-3 text-[var(--text-primary)] disabled:text-[var(--text-muted)] cursor-pointer disabled:cursor-not-allowed"
                  aria-label="Disminuir cantidad"
                >
                  −
                </button>
                <span className="tabular-nums px-4 py-3 text-sm font-bold text-[var(--text-primary)] min-w-[3rem] text-center">
                  {qty}
                </span>
                <button
                  type="button"
                  disabled={outOfStock || qty >= maxBuyable}
                  onClick={() => setQty((q) => Math.min(maxBuyable, q + 1))}
                  className="px-4 py-3 text-[var(--text-primary)] disabled:text-[var(--text-muted)] cursor-pointer disabled:cursor-not-allowed"
                  aria-label="Aumentar cantidad"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                disabled={outOfStock}
                onClick={handleAddToCart}
                className="flex-1 min-w-[200px] py-3.5 px-6 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm uppercase tracking-wider rounded-xl transition-colors disabled:bg-[#2B3032] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed cursor-pointer"
              >
                {outOfStock ? 'Producto no disponible' : 'Agregar al carrito'}
              </button>
            </div>

            <AnimatePresence>
              {cartFeedback && (
                <motion.div
                  layout
                  initial={{ opacity: 0, y: -8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                  className={`p-3 rounded-xl text-xs border flex items-center justify-between gap-2 ${
                    cartFeedback.ok
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                      : 'bg-red-500/10 border-red-500/30 text-red-400'
                  }`}
                >
                  <span>{cartFeedback.text}</span>
                  {cartFeedback.ok && (
                    <button
                      type="button"
                      onClick={() => navigate('cart')}
                      className="font-bold underline cursor-pointer shrink-0"
                    >
                      Ir al carrito
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Technical Specs */}
          {product.specs &&
            typeof product.specs === 'object' &&
            Object.keys(product.specs).length > 0 && (
              <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
                <h2 className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mb-4">
                  Especificaciones técnicas
                </h2>
                <dl className="divide-y divide-[var(--border-color)]">
                  {Object.entries(product.specs).map(([key, value]) => (
                    <div key={key} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                      <dt className="text-[var(--text-secondary)]">{key}</dt>
                      <dd className="font-medium text-[var(--text-primary)] text-right">
                        {String(value ?? '')}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
        </motion.div>
      </div>

      {/* Customer Reviews */}
      <section className="mt-14 pt-10 border-t border-[var(--border-color)] grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5">
          <h2 className="font-['Barlow_Condensed',sans-serif] font-black text-3xl uppercase text-[var(--text-primary)] mb-2">
            Reseñas de clientes
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mb-6">
            Comparte tu experiencia con {product.name}.
          </p>

          <form
            onSubmit={handleReviewSubmit}
            className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5 space-y-4"
          >
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                Calificación
              </label>
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
              >
                <option value={5}>5 estrellas — Excelente</option>
                <option value={4}>4 estrellas — Muy bueno</option>
                <option value={3}>3 estrellas — Bueno</option>
                <option value={2}>2 estrellas — Regular</option>
                <option value={1}>1 estrella — Deficiente</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                Comentario
              </label>
              <textarea
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={
                  currentUser
                    ? 'Cuéntanos qué tal te pareció el desempeño y calidad...'
                    : 'Inicia sesión para dejar tu reseña'
                }
                className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] resize-none"
              />
            </div>

            {reviewError && <p className="text-xs text-red-400">{reviewError}</p>}
            {reviewSuccess && (
              <p className="text-xs text-emerald-400">Reseña publicada correctamente.</p>
            )}

            <button
              type="submit"
              className="px-5 py-2.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm rounded-xl transition-colors cursor-pointer"
            >
              Publicar reseña
            </button>
          </form>
        </div>

        <div className="lg:col-span-7 space-y-3">
          {reviews.length === 0 ? (
            <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-8 text-center">
              <p className="text-sm text-[var(--text-secondary)]">
                Aún no hay reseñas para este producto. Sé el primero en opinar.
              </p>
            </div>
          ) : (
            reviews.map((rev) => (
              <div
                key={rev.id}
                className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-semibold text-sm text-[var(--text-primary)]">
                    {rev.userName}
                  </span>
                  <span className="tabular-nums text-xs text-[var(--text-muted)]">
                    {rev.createdAt} · ★ {rev.rating}/5
                  </span>
                </div>
                <p className="text-sm text-[var(--text-secondary)]">{rev.comment}</p>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
