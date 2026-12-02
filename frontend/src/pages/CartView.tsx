import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { AppState, AppActions } from '../App';
import { formatCOP } from '../utils/currency';
import { resolveProductPricing } from '../utils/promotions';

interface Props {
  state: AppState;
  actions: AppActions;
}

export default function CartView({ state, actions }: Props) {
  const { cart, cartAlerts, products } = state;
  const { navigate, removeFromCart, updateCartQuantity, dismissCartAlerts } = actions;
  const [itemError, setItemError] = useState<{ id: string; text: string } | null>(null);

  const enrichedCart = cart.map((item) => {
    const live = products.find((p) => p.id === item.product.id) || item.product;
    const resolved = resolveProductPricing(live);
    return {
      ...item,
      product: resolved,
    };
  });

  const subtotal = enrichedCart.reduce(
    (sum, item) => sum + item.product.price * item.quantity,
    0,
  );
  const totalUnits = enrichedCart.reduce((sum, item) => sum + item.quantity, 0);
  const shippingCost = 0;
  const total = subtotal + shippingCost;

  const handleQtyChange = (productId: string, nextQty: number) => {
    setItemError(null);
    const res = updateCartQuantity(productId, nextQty);
    if (!res.ok && res.error) {
      setItemError({ id: productId, text: res.error });
    }
  };

  if (enrichedCart.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center">
        {cartAlerts.length > 0 && (
          <div className="mb-8 p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-left">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Actualización de tu carrito
                </p>
                {cartAlerts.map((alert) => (
                  <p key={alert} className="text-xs text-[var(--text-secondary)]">
                    {alert}
                  </p>
                ))}
              </div>
              <button
                type="button"
                onClick={dismissCartAlerts}
                className="text-xs font-semibold text-amber-300 underline cursor-pointer shrink-0"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}

        <div className="w-16 h-16 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl flex items-center justify-center mx-auto mb-5 text-[var(--text-muted)]">
          <svg className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
            <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
            <line x1="3" y1="6" x2="21" y2="6" />
            <path d="M16 10a4 4 0 01-8 0" />
          </svg>
        </div>
        <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-3xl sm:text-4xl uppercase text-[var(--text-primary)] mb-3">
          Tu carrito está vacío. Explora el catálogo para agregar productos
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mb-8">
          Descubre bicicletas, componentes, accesorios e indumentaria con entrega nacional.
        </p>
        <button
          onClick={() => navigate('catalog')}
          className="px-7 py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm rounded-xl transition-colors cursor-pointer"
        >
          Explorar catálogo
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)]">
            Carrito de compras
          </h1>
          <p className="tabular-nums text-sm text-[var(--text-secondary)] mt-1">
            {totalUnits} {totalUnits === 1 ? 'artículo' : 'artículos'} seleccionados
          </p>
        </div>
        <button
          onClick={() => navigate('catalog')}
          className="text-sm text-[var(--brand-text)] hover:underline font-medium cursor-pointer"
        >
          Seguir comprando
        </button>
      </div>

      {cartAlerts.length > 0 && (
        <div className="mb-6 p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
              Ajustes por inventario o cambio de precios
            </p>
            {cartAlerts.map((alert) => (
              <p key={alert} className="text-xs text-[var(--text-secondary)]">
                {alert}
              </p>
            ))}
          </div>
          <button
            type="button"
            onClick={dismissCartAlerts}
            className="text-xs font-semibold text-amber-300 underline cursor-pointer shrink-0"
          >
            Entendido
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <motion.div layout className="lg:col-span-8 space-y-4">
          <AnimatePresence mode="popLayout">
          {enrichedCart.map((item) => {
            const lineTotal = item.product.price * item.quantity;
            const err = itemError?.id === item.product.id ? itemError.text : null;
            const maxQty = Math.min(20, item.product.stock);
            const priceChanged =
              typeof item.savedUnitPrice === 'number' &&
              item.savedUnitPrice !== item.product.price;

            return (
              <motion.div
                key={item.product.id}
                layout="position"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -32, scale: 0.96 }}
                transition={{
                  layout: { duration: 0.34, ease: [0.16, 1, 0.3, 1] },
                  opacity: { duration: 0.22 },
                }}
                className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row gap-4 sm:items-center justify-between"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <button
                    type="button"
                    onClick={() => navigate('product-detail', item.product.id)}
                    className="product-image-frame w-20 h-20 rounded-xl overflow-hidden border border-[var(--border-color)] shrink-0 cursor-pointer"
                  >
                    <img
                      src={item.product.imageUrl}
                      alt={item.product.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain p-1.5"
                    />
                  </button>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {item.product.brand} · Stock: {item.product.stock}
                    </p>
                    <button
                      type="button"
                      onClick={() => navigate('product-detail', item.product.id)}
                      className="font-semibold text-[var(--text-primary)] hover:text-[var(--brand-text)] text-left truncate block max-w-xs sm:max-w-sm cursor-pointer"
                    >
                      {item.product.name}
                    </button>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="tabular-nums text-xs text-[var(--text-secondary)]">
                        Unitario: {formatCOP(item.product.price)}
                      </span>
                      {priceChanged && item.savedUnitPrice && (
                        <span className="tabular-nums text-xs text-[var(--text-muted)] line-through">
                          {formatCOP(item.savedUnitPrice)}
                        </span>
                      )}
                    </div>
                    {err && <p className="text-xs text-red-400 mt-1">{err}</p>}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-5">
                  {/* Stepper (min = 1 per HU11) */}
                  <div className="flex items-center border border-[var(--border-color)] bg-[var(--bg-primary)] rounded-xl">
                    <button
                      type="button"
                      disabled={item.quantity <= 1}
                      onClick={() => handleQtyChange(item.product.id, item.quantity - 1)}
                      className="px-3 py-2 text-sm text-[var(--text-primary)] disabled:text-[var(--text-muted)] cursor-pointer disabled:cursor-not-allowed"
                      aria-label="Disminuir cantidad"
                    >
                      −
                    </button>
                    <span className="tabular-nums px-3 py-2 text-sm font-bold text-[var(--text-primary)]">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (item.quantity >= maxQty) {
                          setItemError({
                            id: item.product.id,
                            text: `Solo hay ${item.product.stock} unidades disponibles`,
                          });
                          return;
                        }
                        handleQtyChange(item.product.id, item.quantity + 1);
                      }}
                      className="px-3 py-2 text-sm text-[var(--text-primary)] cursor-pointer"
                      aria-label="Aumentar cantidad"
                    >
                      +
                    </button>
                  </div>

                  <div className="text-right min-w-[110px]">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      Valor parcial
                    </p>
                    <p className="tabular-nums font-bold text-base text-[var(--text-primary)]">
                      {formatCOP(lineTotal)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeFromCart(item.product.id)}
                    className="text-xs font-semibold text-red-400 hover:text-red-300 px-2.5 py-1.5 rounded-lg hover:bg-red-500/10 transition-colors cursor-pointer"
                  >
                    Eliminar
                  </button>
                </div>
              </motion.div>
            );
          })}
          </AnimatePresence>
        </motion.div>

        {/* Summary */}
        <aside className="lg:col-span-4">
          <motion.div layout className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6 space-y-4 sticky top-24">
            <h2 className="font-['Barlow_Condensed',sans-serif] font-black text-2xl uppercase text-[var(--text-primary)]">
              Resumen de compra
            </h2>

            <div className="space-y-2.5 text-sm border-b border-[var(--border-color)] pb-4">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Subtotal ({totalUnits} unid.)</span>
                <span className="tabular-nums text-[var(--text-primary)] font-medium">
                  {formatCOP(subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Envío nacional</span>
                <span className="text-emerald-400 font-semibold">Gratis</span>
              </div>
            </div>

            <div className="flex justify-between items-baseline">
              <span className="font-semibold text-[var(--text-primary)]">Total a pagar</span>
              <span className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-3xl text-[var(--brand-text)]">
                {formatCOP(total)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => navigate('checkout')}
              className="w-full py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] active:scale-[0.98] text-[#0B0D0E] font-bold text-sm uppercase tracking-wider rounded-xl transition-all duration-200 cursor-pointer"
            >
              Continuar al pago
            </button>
          </motion.div>
        </aside>
      </div>
    </div>
  );
}
