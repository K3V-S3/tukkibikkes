import type { AppState, AppActions } from '../App';
import { formatCOP } from '../utils/currency';

interface Props {
  state: AppState;
  actions: AppActions;
}

export default function OrderConfirmView({ state, actions }: Props) {
  const { orders, lastOrderId } = state;
  const { navigate, startPayPendingOrder } = actions;

  const order = orders.find((o) => o.id === lastOrderId) || orders[0];

  if (!order) {
    return (
      <div className="max-w-2xl mx-auto px-6 py-24 text-center">
        <p className="text-[var(--text-secondary)] mb-6">
          No encontramos información del pedido.
        </p>
        <button
          onClick={() => navigate('catalog')}
          className="px-6 py-3 bg-[var(--brand-action)] text-[#0B0D0E] font-bold rounded-xl cursor-pointer"
        >
          Volver al catálogo
        </button>
      </div>
    );
  }

  const isPending = order.status === 'pending';

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14">
      <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6 sm:p-8 overflow-hidden">
        <div className="text-center pb-6 border-b border-[var(--border-color)]">
          <div
            className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 ${
              isPending
                ? 'bg-amber-500/15 text-amber-400'
                : 'bg-emerald-500/15 text-emerald-400'
            }`}
          >
            {isPending ? (
              <svg className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 3" />
              </svg>
            ) : (
              <svg className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            )}
          </div>

          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--brand-text)]">
            {isPending ? 'Pedido registrado · Pendiente de pago' : 'Pago confirmado'}
          </p>
          <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-2xl sm:text-4xl uppercase text-[var(--text-primary)] mt-1 leading-tight break-all max-w-full">
            Pedido {order.id}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-2">
            {isPending
              ? 'Tu inventario quedó reservado. Puedes completar el pago cuando lo desees desde tu cuenta.'
              : 'Tu pedido quedó registrado correctamente y está listo para despacho.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-6 border-b border-[var(--border-color)] text-sm">
          <div>
            <p className="text-xs uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Detalle de pago
            </p>
            <p className="text-[var(--text-primary)] font-semibold">
              Método: {order.paymentMethod}
            </p>
            <p className="text-[var(--text-secondary)]">
              Estado: {order.paymentStatus || (isPending ? 'Pendiente' : 'Aprobado')}
            </p>
            {order.transactionCode && (
              <p className="tabular-nums text-xs text-[var(--brand-text)] mt-1 break-all">
                Código transacción: {order.transactionCode}
              </p>
            )}
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Dirección de entrega
            </p>
            <p className="text-[var(--text-primary)] font-semibold">
              {order.shipping?.name || order.userName}
            </p>
            <p className="text-[var(--text-secondary)]">
              {[order.shipping?.city, order.shipping?.neighborhood]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="text-[var(--text-secondary)]">{order.shipping?.address}</p>
          </div>
        </div>

        <div className="py-6 border-b border-[var(--border-color)] space-y-2.5">
          <p className="text-xs uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Productos del pedido
          </p>
          {order.items.map((item, idx) => (
            <div key={`${item.name}-${idx}`} className="flex justify-between text-sm gap-4">
              <span className="text-[var(--text-secondary)]">
                {item.name} × <span className="tabular-nums">{item.quantity}</span>
              </span>
              <span className="tabular-nums font-semibold text-[var(--text-primary)] shrink-0">
                {formatCOP(item.price * item.quantity)}
              </span>
            </div>
          ))}
        </div>

        <div className="flex justify-between items-baseline pt-5 pb-6">
          <span className="font-semibold text-[var(--text-primary)]">Total</span>
          <span className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-3xl text-[var(--brand-text)]">
            {formatCOP(order.total)}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          {isPending && (
            <button
              type="button"
              onClick={() => startPayPendingOrder(order.id)}
              className="px-6 py-3 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm rounded-xl transition-colors cursor-pointer"
            >
              Completar pago ahora
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('account')}
            className="px-6 py-3 bg-[var(--bg-primary)] hover:bg-[var(--surface-subtle)] border border-[var(--border-color)] text-[var(--text-primary)] font-semibold text-sm rounded-xl transition-colors cursor-pointer"
          >
            Ver en Mis pedidos
          </button>
          <button
            type="button"
            onClick={() => navigate('catalog')}
            className="px-6 py-3 bg-[var(--bg-primary)] hover:bg-[var(--surface-subtle)] border border-[var(--border-color)] text-[var(--text-secondary)] font-semibold text-sm rounded-xl transition-colors cursor-pointer"
          >
            Seguir comprando
          </button>
        </div>
      </div>
    </div>
  );
}
