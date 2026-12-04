import { useState } from 'react';
import type { AppState, AppActions } from '../App';
import { formatCOP } from '../utils/currency';
import { DEFAULT_PRODUCT_IMAGE } from '../utils/catalogImages';
import { isPromotionActive, resolveProductPricing } from '../utils/promotions';

interface Props {
  state: AppState;
  actions: AppActions;
}

export default function CartView({ state, actions }: Props) {
  const { cart, products, currentUser } = state;
  const { navigate, updateCartQuantity, removeFromCart, clearCart } = actions;
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const today = new Date().toISOString().slice(0, 10);

  const resolvedItems = cart.map((item) => {
    const liveProduct = products.find((p) => p.id === item.product.id) || item.product;
    const resolved = resolveProductPricing(liveProduct, today);
    const promoActive = isPromotionActive(liveProduct, today);
    const effectiveStock = Math.max(0, Math.min(liveProduct.stock, item.product.stock));
    return {
      rawProductId: item.product.id,
      product: resolved,
      quantity: item.quantity,
      effectiveStock,
      promoActive,
      lineTotal: resolved.price * item.quantity,
    };
  });

  const subtotal = resolvedItems.reduce((acc, row) => acc + row.lineTotal, 0);
  const totalCount = resolvedItems.reduce((acc, row) => acc + row.quantity, 0);
  const shippingCost = 0;
  const total = subtotal + shippingCost;

  const handleQtyChange = async (productId: string, nextQty: number, maxStock: number) => {
    setActionError('');
    if (nextQty < 1) {
      setBusyId(productId);
      const res = await removeFromCart(productId);
      setBusyId(null);
      if (!res.ok) setActionError(res.error || 'No se pudo eliminar el producto.');
      return;
    }
    if (maxStock <= 0) {
      setActionError('Este producto no tiene stock disponible en este momento.');
      return;
    }
    if (nextQty > maxStock) {
      setActionError(`Solo hay ${maxStock} unidades disponibles en inventario.`);
      return;
    }
    setBusyId(productId);
    const res = await updateCartQuantity(productId, nextQty);
    setBusyId(null);
    if (!res.ok) setActionError(res.error || 'No se pudo actualizar la cantidad.');
  };

  const handleRemove = async (productId: string) => {
    setActionError('');
    setBusyId(productId);
    const res = await removeFromCart(productId);
    setBusyId(null);
    if (!res.ok) setActionError(res.error || 'No se pudo eliminar el producto.');
  };

  const handleClear = async () => {
    setActionError('');
    setBusyId('clear');
    const res = await clearCart();
    setBusyId(null);
    if (!res.ok) setActionError(res.error || 'No se pudo vaciar el carrito.');
  };

  const handleProceedCheckout = () => {
    setActionError('');
    if (!resolvedItems.length) return;
    for (const row of resolvedItems) {
      if (row.effectiveStock <= 0 || row.quantity > row.effectiveStock) {
        setActionError(
          `Revisa la cantidad de "${row.product.name}". Disponible: ${row.effectiveStock}.`,
        );
        return;
      }
    }
    navigate('checkout');
  };

  if (!resolvedItems.length) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-24 text-center">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--brand-text)] mb-2">
          Carrito de compras
        </p>
        <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)] mb-3">
          Tu carrito está vacío
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mb-6">
          Explora bicicletas, componentes, indumentaria y accesorios para armar tu pedido.
        </p>
        <button
          type="button"
          onClick={() => navigate('catalog')}
          className="px-6 py-3 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm rounded-xl transition-colors cursor-pointer"
        >
          Ir al catálogo
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--brand-text)]">
            Carrito de compras
          </p>
          <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)] mt-1">
            Tu pedido ({totalCount} {totalCount === 1 ? 'artículo' : 'artículos'})
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('catalog')}
            className="px-4 py-2 border border-[var(--border-color)] hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--text-primary)] rounded-xl cursor-pointer"
          >
            Seguir comprando
          </button>
          <button
            type="button"
            disabled={busyId === 'clear'}
            onClick={() => void handleClear()}
            className="px-4 py-2 border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-xs font-semibold text-red-400 rounded-xl cursor-pointer disabled:opacity-60"
          >
            Vaciar carrito
          </button>
        </div>
      </div>

      {!currentUser && (
        <div className="mb-6 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            Estás comprando como invitado. Inicia sesión si quieres sincronizar tu carrito en tu cuenta.
          </span>
          <button
            type="button"
            onClick={() => navigate('login')}
            className="font-bold underline text-amber-200 cursor-pointer shrink-0"
          >
            Iniciar sesión
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="mb-6 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400"
        >
          {actionError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 space-y-4">
          {resolvedItems.map((row) => {
            const { product, quantity, effectiveStock, promoActive, lineTotal, rawProductId } = row;
            const isBusy = busyId === rawProductId;
            return (
              <div
                key={rawProductId}
                className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4"
              >
                <button
                  type="button"
                  onClick={() => navigate('product-detail', product.id)}
                  className="w-24 h-24 rounded-xl overflow-hidden bg-[#EEF1EF] border border-[var(--border-color)] shrink-0 cursor-pointer"
                >
                  <img
                    src={product.imageUrl || DEFAULT_PRODUCT_IMAGE}
                    alt={product.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>

                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--brand-text)]">
                    {product.brand}
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('product-detail', product.id)}
                    className="text-left font-bold text-base text-[var(--text-primary)] hover:underline truncate block cursor-pointer"
                  >
                    {product.name}
                  </button>
                  <div className="mt-1 flex flex-wrap items-baseline gap-2">
                    <span className="tabular-nums font-bold text-sm text-[var(--text-primary)]">
                      {formatCOP(product.price)}
                    </span>
                    {promoActive && product.originalPrice && product.originalPrice > product.price && (
                      <span className="tabular-nums text-xs line-through text-[var(--text-muted)]">
                        {formatCOP(product.originalPrice)}
                      </span>
                    )}
                    <span className="tabular-nums text-xs text-[var(--text-muted)]">
                      · Stock disp.: {effectiveStock}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 w-full sm:w-auto">
                  <div className="inline-flex items-center border border-[var(--border-color)] rounded-xl bg-[var(--bg-primary)]">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQtyChange(rawProductId, quantity - 1, effectiveStock)}
                      aria-label="Disminuir cantidad"
                      className="w-9 h-9 text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] rounded-l-xl cursor-pointer disabled:opacity-50"
                    >
                      −
                    </button>
                    <span className="tabular-nums px-3 text-sm font-bold text-[var(--text-primary)]">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      disabled={isBusy || quantity >= effectiveStock}
                      onClick={() => void handleQtyChange(rawProductId, quantity + 1, effectiveStock)}
                      aria-label="Aumentar cantidad"
                      className="w-9 h-9 text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] rounded-r-xl cursor-pointer disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>

                  <div className="text-right min-w-[96px]">
                    <p className="tabular-nums font-bold text-sm text-[var(--text-primary)]">
                      {formatCOP(lineTotal)}
                    </p>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRemove(rawProductId)}
                      className="text-xs text-red-400 hover:underline mt-0.5 cursor-pointer disabled:opacity-50"
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <aside className="lg:col-span-4">
          <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6 space-y-4 sticky top-24">
            <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)]">
              Resumen
            </h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Subtotal</span>
                <span className="tabular-nums text-[var(--text-primary)]">
                  {formatCOP(subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Envío</span>
                <span className="text-emerald-400 font-semibold">Gratis</span>
              </div>
              <div className="pt-3 border-t border-[var(--border-color)] flex justify-between items-baseline">
                <span className="font-bold text-[var(--text-primary)]">Total</span>
                <span className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-3xl text-[var(--brand-text)]">
                  {formatCOP(total)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleProceedCheckout}
              className="w-full py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
            >
              Continuar al checkout
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
