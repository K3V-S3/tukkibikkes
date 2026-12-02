import { useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import type { AppState, AppActions } from '../App';
import type { Order, OrderStatus } from '../types';
import { formatCOP } from '../utils/currency';
import { isValidEmail, EMAIL_FORMAT_ERROR } from '../utils/emailValidation';
import { isValidNewPassword, PASSWORD_POLICY_ERROR } from '../utils/passwordPolicy';
import { getUserInitials } from '../utils/normalizeUser';

interface Props {
  state: AppState;
  actions: AppActions;
}

const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'Pendiente de pago',
    badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  },
  confirmed: {
    label: 'Pagado',
    badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  },
  shipped: {
    label: 'Enviado',
    badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  },
  delivered: {
    label: 'Entregado',
    badgeClass: 'bg-[var(--brand-action)]/15 text-[var(--brand-text)] border-[var(--brand-action)]/30',
  },
  cancelled: {
    label: 'Cancelado',
    badgeClass: 'bg-red-500/15 text-red-400 border-red-500/30',
  },
};

export default function AccountView({ state, actions }: Props) {
  const { currentUser, orders } = state;
  const {
    navigate,
    updateProfile,
    changePassword,
    startPayPendingOrder,
    cancelPendingOrder,
    logout,
  } = actions;

  const [tab, setTab] = useState<'orders' | 'profile' | 'security'>('orders');
  const [name, setName] = useState(currentUser?.name || '');
  const [document, setDocument] = useState(currentUser?.document || '');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [profileNotice, setProfileNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordNotice, setPasswordNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [passwordLoading, setPasswordLoading] = useState(false);

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [confirmCancelOrder, setConfirmCancelOrder] = useState<Order | null>(null);
  const [orderActionNotice, setOrderActionNotice] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [cancelling, setCancelling] = useState(false);

  if (!currentUser) {
    return (
      <div className="max-w-md mx-auto px-6 py-24 text-center">
        <p className="text-[var(--text-secondary)] mb-4">
          Inicia sesión para consultar tu cuenta y pedidos.
        </p>
        <button
          onClick={() => navigate('login')}
          className="px-6 py-3 bg-[var(--brand-action)] text-[#0B0D0E] font-bold rounded-xl cursor-pointer"
        >
          Iniciar sesión
        </button>
      </div>
    );
  }

  const userOrders = orders.filter((o) => o.userId === currentUser.id);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileNotice(null);
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanDoc = document.replace(/\D/g, '');

    if (cleanName.length < 2) {
      setProfileNotice({ ok: false, text: 'El nombre debe tener al menos 2 caracteres.' });
      return;
    }
    if (cleanDoc && (cleanDoc.length < 5 || cleanDoc.length > 20)) {
      setProfileNotice({
        ok: false,
        text: 'El número de documento debe tener entre 5 y 20 dígitos.',
      });
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setProfileNotice({ ok: false, text: EMAIL_FORMAT_ERROR });
      return;
    }

    setProfileLoading(true);
    const res = await updateProfile(cleanName, cleanEmail, cleanDoc);
    setProfileLoading(false);
    setProfileNotice({
      ok: res.ok,
      text: res.ok
        ? res.message || 'Información actualizada correctamente.'
        : res.error || 'No se pudo actualizar tu información.',
    });
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordNotice(null);
    if (!currentPassword) {
      setPasswordNotice({ ok: false, text: 'Ingresa tu contraseña actual.' });
      return;
    }
    if (!isValidNewPassword(newPassword)) {
      setPasswordNotice({ ok: false, text: PASSWORD_POLICY_ERROR });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordNotice({ ok: false, text: 'Las contraseñas nuevas no coinciden.' });
      return;
    }
    setPasswordLoading(true);
    const ok = await changePassword(currentPassword, newPassword);
    setPasswordLoading(false);
    if (ok) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordNotice({ ok: true, text: 'Contraseña actualizada correctamente.' });
    } else {
      setPasswordNotice({ ok: false, text: 'La contraseña actual no es correcta.' });
    }
  };

  const handleConfirmCancel = async () => {
    if (!confirmCancelOrder) return;
    setCancelling(true);
    const res = await cancelPendingOrder(confirmCancelOrder.id);
    setCancelling(false);
    setConfirmCancelOrder(null);
    setSelectedOrder(null);
    setOrderActionNotice({
      ok: res.ok,
      text: res.ok
        ? res.message || 'Pedido cancelado correctamente.'
        : res.error || 'No se pudo cancelar el pedido.',
    });
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
      {/* Header */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6 mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[var(--brand-action)]/15 flex items-center justify-center">
            <span className="font-['Barlow_Condensed',sans-serif] font-black text-2xl text-[var(--brand-text)]">
              {getUserInitials(currentUser.name)}
            </span>
          </div>
          <div>
            <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-3xl uppercase text-[var(--text-primary)] leading-none">
              {currentUser.name}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">{currentUser.email}</p>
            <p className="tabular-nums text-xs text-[var(--text-muted)] mt-0.5">
              Documento: {currentUser.document || 'Sin registrar'} · Registro: {currentUser.createdAt}
              {currentUser.lastAccessAt ? ` · Último acceso: ${currentUser.lastAccessAt}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {currentUser.role === 'admin' && (
            <button
              onClick={() => navigate('admin-dashboard')}
              className="px-4 py-2 bg-[var(--brand-action)] text-[#0B0D0E] font-bold text-xs rounded-xl cursor-pointer"
            >
              Panel Admin
            </button>
          )}
          <button
            onClick={logout}
            className="px-4 py-2 border border-[var(--border-color)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-xl cursor-pointer"
          >
            Cerrar sesión
          </button>
        </div>
      </div>

      {/* Tabs */}
      <LayoutGroup id="account-tabs">
        <div className="flex items-center gap-2 mb-6 border-b border-[var(--border-color)] pb-3">
          {(
            [
              { id: 'orders', label: `Mis pedidos (${userOrders.length})` },
              { id: 'profile', label: 'Datos personales' },
              { id: 'security', label: 'Seguridad' },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`relative px-4 py-2 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'text-[#0B0D0E]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="account-tab-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 rounded-xl bg-[var(--brand-action)]"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>

      <AnimatePresence mode="wait">
      {tab === 'orders' && (
        <motion.div
          key="orders"
          layout="position"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-4"
        >
          {orderActionNotice && (
            <div
              className={`p-3 rounded-xl text-xs border ${
                orderActionNotice.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-red-500/10 border-red-500/30 text-red-400'
              }`}
            >
              {orderActionNotice.text}
            </div>
          )}

          {userOrders.length === 0 ? (
            <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-12 text-center">
              <p className="text-[var(--text-primary)] font-semibold mb-2">
                Aún no tienes pedidos registrados
              </p>
              <p className="text-sm text-[var(--text-secondary)] mb-6">
                Explora nuestro catálogo para realizar tu primera compra.
              </p>
              <button
                onClick={() => navigate('catalog')}
                className="px-6 py-2.5 bg-[var(--brand-action)] text-[#0B0D0E] font-bold text-sm rounded-xl cursor-pointer"
              >
                Ir al catálogo
              </button>
            </div>
          ) : (
            userOrders.map((order) => {
              const meta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.pending;
              const isPending = order.status === 'pending';

              return (
                <div
                  key={order.id}
                  className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="tabular-nums font-bold text-[var(--text-primary)]">
                        {order.id}
                      </span>
                      <span
                        className={`text-xs font-semibold px-2.5 py-0.5 rounded-md border ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <span className="tabular-nums text-xs text-[var(--text-muted)]">
                        {order.date} · {order.paymentMethod}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {order.items.map((i) => `${i.name} (×${i.quantity})`).join(', ')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <span className="tabular-nums font-bold text-lg text-[var(--text-primary)] mr-2">
                      {formatCOP(order.total)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedOrder(order)}
                      className="px-3.5 py-2 border border-[var(--border-color)] hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--text-primary)] rounded-xl cursor-pointer"
                    >
                      Ver detalle
                    </button>
                    {isPending && (
                      <>
                        <button
                          type="button"
                          onClick={() => startPayPendingOrder(order.id)}
                          className="px-3.5 py-2 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] text-xs font-bold rounded-xl cursor-pointer"
                        >
                          Pagar ahora
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCancelOrder(order)}
                          className="px-3.5 py-2 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-semibold rounded-xl cursor-pointer"
                        >
                          Cancelar pedido
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </motion.div>
      )}

      {tab === 'profile' && (
        <motion.form
          key="profile"
          layout="position"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          onSubmit={handleProfileSave}
          className="max-w-lg bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6 space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              Nombre completo
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              Número de documento
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={document}
              onChange={(e) => setDocument(e.target.value.replace(/\D/g, '').slice(0, 20))}
              className="tabular-nums w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              Correo electrónico
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
            />
          </div>

          {profileNotice && (
            <p className={`text-xs ${profileNotice.ok ? 'text-emerald-400' : 'text-red-400'}`}>
              {profileNotice.text}
            </p>
          )}

          <button
            type="submit"
            disabled={profileLoading}
            className="px-6 py-3 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm rounded-xl cursor-pointer disabled:opacity-60"
          >
            {profileLoading ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </motion.form>
      )}

      {tab === 'security' && (
        <motion.form
          key="security"
          layout="position"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          onSubmit={handlePasswordChange}
          className="max-w-lg bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6 space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              Contraseña actual
            </label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              Nueva contraseña
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              Confirmar nueva contraseña
            </label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
            />
          </div>

          {passwordNotice && (
            <p className={`text-xs ${passwordNotice.ok ? 'text-emerald-400' : 'text-red-400'}`}>
              {passwordNotice.text}
            </p>
          )}

          <button
            type="submit"
            disabled={passwordLoading}
            className="px-6 py-3 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm rounded-xl cursor-pointer disabled:opacity-60"
          >
            {passwordLoading ? 'Actualizando...' : 'Actualizar contraseña'}
          </button>
        </motion.form>
      )}
      </AnimatePresence>

      {/* Order Detail Modal (HU08) */}
      <AnimatePresence>
      {selectedOrder && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border-color)]">
              <div>
                <p className="text-xs text-[var(--brand-text)] font-bold uppercase tracking-wider">
                  Detalle de pedido
                </p>
                <h2 className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-3xl text-[var(--text-primary)]">
                  {selectedOrder.id}
                </h2>
                <p className="tabular-nums text-xs text-[var(--text-muted)]">
                  Fecha: {selectedOrder.date} · {ORDER_STATUS_META[selectedOrder.status].label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] text-lg font-bold cursor-pointer"
                aria-label="Cerrar detalle"
              >
                ×
              </button>
            </div>

            <div className="py-4 border-b border-[var(--border-color)] text-sm space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Entrega y pago
              </p>
              <p className="text-[var(--text-primary)]">
                {selectedOrder.shipping?.name || currentUser.name} ·{' '}
                {selectedOrder.shipping?.phone || 'Sin teléfono'}
              </p>
              <p className="text-[var(--text-secondary)]">
                {[
                  selectedOrder.shipping?.city,
                  selectedOrder.shipping?.neighborhood,
                  selectedOrder.shipping?.address,
                ]
                  .filter(Boolean)
                  .join(', ') || 'Dirección estándar'}
              </p>
              <p className="text-xs text-[var(--text-secondary)] pt-1">
                Método: <strong>{selectedOrder.paymentMethod}</strong> · Estado pago:{' '}
                <strong>{selectedOrder.paymentStatus || 'Aprobado'}</strong>
                {selectedOrder.transactionCode ? ` · Transacción: ${selectedOrder.transactionCode}` : ''}
              </p>
            </div>

            <div className="py-4 border-b border-[var(--border-color)] space-y-2 text-sm">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Artículos
              </p>
              {selectedOrder.items.map((item, idx) => (
                <div key={`${item.name}-${idx}`} className="flex justify-between gap-3">
                  <span className="text-[var(--text-secondary)]">
                    {item.name} × <span className="tabular-nums">{item.quantity}</span>
                  </span>
                  <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                    {formatCOP(item.price * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex justify-between items-baseline pt-4 pb-5">
              <span className="font-semibold text-[var(--text-primary)]">Total</span>
              <span className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-3xl text-[var(--brand-text)]">
                {formatCOP(selectedOrder.total)}
              </span>
            </div>

            <div className="flex justify-end gap-2">
              {selectedOrder.status === 'pending' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedOrder;
                      setSelectedOrder(null);
                      setConfirmCancelOrder(target);
                    }}
                    className="px-4 py-2 bg-red-500/10 text-red-400 border border-red-500/30 text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    Cancelar pedido
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const id = selectedOrder.id;
                      setSelectedOrder(null);
                      startPayPendingOrder(id);
                    }}
                    className="px-4 py-2 bg-[var(--brand-action)] text-[#0B0D0E] text-xs font-bold rounded-xl cursor-pointer"
                  >
                    Pagar ahora
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="px-4 py-2 border border-[var(--border-color)] text-xs text-[var(--text-secondary)] rounded-xl cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Cancel Pending Order Confirmation (HU09) */}
      <AnimatePresence>
      {confirmCancelOrder && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl w-full max-w-sm p-6"
          >
            <h3 className="font-['Barlow_Condensed',sans-serif] font-black text-2xl uppercase text-[var(--text-primary)] mb-2">
              Cancelar pedido {confirmCancelOrder.id}
            </h3>
            <p className="text-sm text-[var(--text-secondary)] mb-6">
              ¿Confirmas la cancelación de este pedido pendiente? Las unidades reservadas volverán automáticamente al inventario.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmCancelOrder(null)}
                className="px-4 py-2 border border-[var(--border-color)] text-xs text-[var(--text-secondary)] rounded-xl cursor-pointer"
              >
                Mantener pedido
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleConfirmCancel()}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white text-xs font-bold rounded-xl cursor-pointer disabled:opacity-60"
              >
                {cancelling ? 'Cancelando...' : 'Sí, cancelar pedido'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
