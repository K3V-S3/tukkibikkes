import { useState } from 'react';
import type { AppState, AppActions } from '../App';
import type { PaymentMethodCode } from '../types';
import { formatCOP } from '../utils/currency';
import { isValidEmail } from '../utils/emailValidation';
import { resolveProductPricing } from '../utils/promotions';
import { smoothScrollToY } from '../utils/smoothScroll';

interface Props {
  state: AppState;
  actions: AppActions;
}

export default function CheckoutView({ state, actions }: Props) {
  const { currentUser, cart, orders, pendingPayOrderId } = state;
  const { navigate, placeOrder, payPendingOrder } = actions;

  const pendingOrder = pendingPayOrderId
    ? orders.find((o) => o.id === pendingPayOrderId && o.status === 'pending')
    : undefined;

  const isPayingExistingPending = Boolean(pendingOrder);

  const [step, setStep] = useState<'shipping' | 'payment'>(
    isPayingExistingPending ? 'payment' : 'shipping',
  );

  // Shipping fields (Data Dictionary: ciudad, barrio, direccion_detalle, notas)
  const [name, setName] = useState(
    pendingOrder?.shipping?.name || currentUser?.name || '',
  );
  const [email, setEmail] = useState(
    pendingOrder?.shipping?.email || currentUser?.email || '',
  );
  const [phone, setPhone] = useState(pendingOrder?.shipping?.phone || '');
  const [city, setCity] = useState(pendingOrder?.shipping?.city || '');
  const [neighborhood, setNeighborhood] = useState(
    pendingOrder?.shipping?.neighborhood || '',
  );
  const [address, setAddress] = useState(pendingOrder?.shipping?.address || '');
  const [notes, setNotes] = useState(pendingOrder?.shipping?.notes || '');
  const [shippingErrors, setShippingErrors] = useState<Record<string, string>>({});

  // Simulated Payment fields (TARJETA | PSE | TRANSFERENCIA) — PCI-DSS safe (never persisted)
  const [method, setMethod] = useState<PaymentMethodCode>('TARJETA');
  const [simulatedResult, setSimulatedResult] = useState<'approved' | 'declined'>('approved');

  // TARJETA fields
  const [cardHolder, setCardHolder] = useState(currentUser?.name || '');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');

  // PSE fields
  const [pseBank, setPseBank] = useState('Bancolombia');
  const [pseDocument, setPseDocument] = useState(currentUser?.document || '');
  const [pseEmail, setPseEmail] = useState(currentUser?.email || '');

  // TRANSFERENCIA fields
  const [transferBank, setTransferBank] = useState('Nequi / Bancolombia');
  const [transferReference, setTransferReference] = useState('');

  const [paymentErrors, setPaymentErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [loading, setLoading] = useState(false);

  const items = pendingOrder
    ? pendingOrder.items
    : cart.map((c) => {
        const resolved = resolveProductPricing(c.product);
        return {
          productId: resolved.id,
          name: resolved.name,
          quantity: c.quantity,
          price: resolved.price,
        };
      });

  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const shippingCost = 0;
  const total = subtotal + shippingCost;

  if (!items.length) {
    return (
      <div className="max-w-2xl mx-auto px-6 py-24 text-center">
        <p className="text-[var(--text-secondary)] mb-5">
          No hay productos seleccionados para finalizar el pedido.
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

  const validateShipping = (): boolean => {
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = 'Ingresa el nombre del destinatario.';
    if (!isValidEmail(email.trim().toLowerCase())) {
      errs.email = 'Ingresa un correo electrónico válido.';
    }
    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length < 7 || cleanPhone.length > 15) {
      errs.phone = 'Ingresa un teléfono de contacto válido (7 a 15 dígitos).';
    }
    if (city.trim().length < 2) errs.city = 'Ingresa la ciudad de entrega.';
    if (address.trim().length < 5) {
      errs.address = 'Ingresa la dirección exacta de entrega.';
    }
    setShippingErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validatePaymentFields = (): boolean => {
    const errs: Record<string, string> = {};
    if (method === 'TARJETA') {
      if (cardHolder.trim().length < 3) errs.cardHolder = 'Ingresa el nombre del titular.';
      const digits = cardNumber.replace(/\D/g, '');
      if (digits.length < 13 || digits.length > 19) {
        errs.cardNumber = 'Número de tarjeta inválido (13 a 19 dígitos).';
      }
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(cardExpiry.trim())) {
        errs.cardExpiry = 'Usa formato MM/AA.';
      }
      if (!/^\d{3,4}$/.test(cardCvv.trim())) {
        errs.cardCvv = 'CVV debe tener 3 o 4 dígitos.';
      }
    } else if (method === 'PSE') {
      if (!pseBank) errs.pseBank = 'Selecciona una entidad bancaria.';
      if (pseDocument.replace(/\D/g, '').length < 5) {
        errs.pseDocument = 'Ingresa un número de documento válido.';
      }
      if (!isValidEmail(pseEmail.trim().toLowerCase())) {
        errs.pseEmail = 'Ingresa un correo válido para PSE.';
      }
    } else if (method === 'TRANSFERENCIA') {
      if (!transferBank.trim()) errs.transferBank = 'Indica la entidad origen.';
      if (transferReference.trim().length < 4) {
        errs.transferReference = 'Ingresa el número de referencia o comprobante (mín. 4 caracteres).';
      }
    }
    setPaymentErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSaveAsPending = async () => {
    setSubmitError('');
    if (!validateShipping()) return;
    setLoading(true);
    const res = await placeOrder({
      method,
      shipping: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        city: city.trim(),
        neighborhood: neighborhood.trim(),
        address: address.trim(),
        notes: notes.trim(),
      },
      mode: 'pending',
    });
    setLoading(false);
    if (res.ok) {
      navigate('order-confirm');
    } else {
      setSubmitError(res.error || 'No se pudo guardar el pedido pendiente.');
    }
  };

  const handleContinueToPayment = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    if (!validateShipping()) return;
    setStep('payment');
    smoothScrollToY(0, 560);
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    if (!validatePaymentFields()) return;

    setLoading(true);
    const res = isPayingExistingPending && pendingOrder
      ? await payPendingOrder(pendingOrder.id, method, simulatedResult)
      : await placeOrder({
          method,
          shipping: {
            name: name.trim(),
            email: email.trim().toLowerCase(),
            phone: phone.trim(),
            city: city.trim(),
            neighborhood: neighborhood.trim(),
            address: address.trim(),
            notes: notes.trim(),
          },
          mode: 'pay',
          simulatedResult,
        });
    setLoading(false);

    // Clear sensitive card inputs immediately (PCI-DSS safe)
    setCardNumber('');
    setCardExpiry('');
    setCardCvv('');

    if (res.ok) {
      navigate('order-confirm');
    } else {
      setSubmitError(
        res.error || 'Pago rechazado. Verifica los datos ingresados e inténtalo nuevamente.',
      );
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <button
            type="button"
            onClick={() => navigate(isPayingExistingPending ? 'account' : 'cart')}
            className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] mb-2 inline-flex items-center gap-1.5 cursor-pointer"
          >
            ← {isPayingExistingPending ? 'Volver a mis pedidos' : 'Volver al carrito'}
          </button>
          <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)]">
            {isPayingExistingPending
              ? `Pagar pedido ${pendingOrder?.id}`
              : 'Finalizar compra'}
          </h1>
        </div>

        <div className="flex items-center gap-2 text-xs font-semibold">
          <span
            className={`px-3 py-1.5 rounded-lg ${
              step === 'shipping'
                ? 'bg-[var(--brand-action)] text-[#0B0D0E]'
                : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] border border-[var(--border-color)]'
            }`}
          >
            1. Envío y resumen
          </span>
          <span
            className={`px-3 py-1.5 rounded-lg ${
              step === 'payment'
                ? 'bg-[var(--brand-action)] text-[#0B0D0E]'
                : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] border border-[var(--border-color)]'
            }`}
          >
            2. Pago simulado
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7">
          {step === 'shipping' ? (
            <form
              onSubmit={handleContinueToPayment}
              className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6 space-y-4"
            >
              <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)]">
                Datos de envío
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Nombre completo *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                  {shippingErrors.name && (
                    <p className="text-xs text-red-400 mt-1">{shippingErrors.name}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Correo electrónico *
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                  {shippingErrors.email && (
                    <p className="text-xs text-red-400 mt-1">{shippingErrors.email}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Teléfono / Celular *
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="3001234567"
                    className="tabular-nums w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                  {shippingErrors.phone && (
                    <p className="text-xs text-red-400 mt-1">{shippingErrors.phone}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Ciudad *
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Bogotá D.C."
                    className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                  {shippingErrors.city && (
                    <p className="text-xs text-red-400 mt-1">{shippingErrors.city}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Barrio
                  </label>
                  <input
                    type="text"
                    value={neighborhood}
                    onChange={(e) => setNeighborhood(e.target.value)}
                    placeholder="Chapinero"
                    className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Dirección exacta de entrega *
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Cra 15 # 82-40 Apto 302"
                  className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                />
                {shippingErrors.address && (
                  <p className="text-xs text-red-400 mt-1">{shippingErrors.address}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Observaciones de entrega (opcional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Indicaciones de portería u horario preferido"
                  className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)] resize-none"
                />
              </div>

              {submitError && (
                <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-400">
                  {submitError}
                </div>
              )}

              <div className="pt-2 flex flex-col sm:flex-row gap-3">
                <button
                  type="submit"
                  className="flex-1 py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm rounded-xl transition-colors cursor-pointer"
                >
                  Continuar al pago
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleSaveAsPending()}
                  className="px-5 py-3.5 bg-[var(--bg-primary)] hover:bg-[var(--surface-subtle)] border border-[var(--border-color)] text-[var(--text-primary)] font-semibold text-sm rounded-xl transition-colors cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Guardando...' : 'Guardar como pendiente'}
                </button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={handlePaySubmit}
              className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6 space-y-5"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)]">
                  Método de pago (Entorno simulado)
                </h2>
                {!isPayingExistingPending && (
                  <button
                    type="button"
                    onClick={() => setStep('shipping')}
                    className="text-xs text-[var(--brand-text)] hover:underline cursor-pointer"
                  >
                    Editar envío
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { code: 'TARJETA', label: 'Tarjeta' },
                    { code: 'PSE', label: 'PSE' },
                    { code: 'TRANSFERENCIA', label: 'Transferencia' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      setMethod(item.code);
                      setPaymentErrors({});
                      setSubmitError('');
                    }}
                    className={`py-3 px-2 rounded-xl text-xs sm:text-sm font-bold border transition-colors cursor-pointer ${
                      method === item.code
                        ? 'bg-[var(--brand-action)] text-[#0B0D0E] border-[var(--brand-action)]'
                        : 'bg-[var(--bg-primary)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {method === 'TARJETA' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Titular de la tarjeta
                    </label>
                    <input
                      type="text"
                      value={cardHolder}
                      onChange={(e) => setCardHolder(e.target.value)}
                      placeholder="Nombre como aparece en la tarjeta"
                      className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                    />
                    {paymentErrors.cardHolder && (
                      <p className="text-xs text-red-400 mt-1">{paymentErrors.cardHolder}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Número de tarjeta (solo validación local)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={19}
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value.replace(/[^\d\s]/g, ''))}
                      placeholder="4111 1111 1111 1111"
                      className="tabular-nums w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                    />
                    {paymentErrors.cardNumber && (
                      <p className="text-xs text-red-400 mt-1">{paymentErrors.cardNumber}</p>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        Vencimiento (MM/AA)
                      </label>
                      <input
                        type="text"
                        maxLength={5}
                        value={cardExpiry}
                        onChange={(e) => setCardExpiry(e.target.value)}
                        placeholder="12/29"
                        className="tabular-nums w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                      />
                      {paymentErrors.cardExpiry && (
                        <p className="text-xs text-red-400 mt-1">{paymentErrors.cardExpiry}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        CVV (no se almacena)
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        value={cardCvv}
                        onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="123"
                        className="tabular-nums w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                      />
                      {paymentErrors.cardCvv && (
                        <p className="text-xs text-red-400 mt-1">{paymentErrors.cardCvv}</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {method === 'PSE' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Banco
                    </label>
                    <select
                      value={pseBank}
                      onChange={(e) => setPseBank(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                    >
                      <option value="Bancolombia">Bancolombia</option>
                      <option value="Banco de Bogotá">Banco de Bogotá</option>
                      <option value="Davivienda">Davivienda</option>
                      <option value="Nequi">Nequi</option>
                      <option value="Daviplata">Daviplata</option>
                    </select>
                    {paymentErrors.pseBank && (
                      <p className="text-xs text-red-400 mt-1">{paymentErrors.pseBank}</p>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        Documento titular
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={pseDocument}
                        onChange={(e) => setPseDocument(e.target.value.replace(/\D/g, ''))}
                        className="tabular-nums w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                      />
                      {paymentErrors.pseDocument && (
                        <p className="text-xs text-red-400 mt-1">{paymentErrors.pseDocument}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        Correo registrado PSE
                      </label>
                      <input
                        type="email"
                        value={pseEmail}
                        onChange={(e) => setPseEmail(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                      />
                      {paymentErrors.pseEmail && (
                        <p className="text-xs text-red-400 mt-1">{paymentErrors.pseEmail}</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {method === 'TRANSFERENCIA' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Banco o billetera origen
                    </label>
                    <input
                      type="text"
                      value={transferBank}
                      onChange={(e) => setTransferBank(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                    />
                    {paymentErrors.transferBank && (
                      <p className="text-xs text-red-400 mt-1">{paymentErrors.transferBank}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Número de referencia / comprobante
                    </label>
                    <input
                      type="text"
                      value={transferReference}
                      onChange={(e) => setTransferReference(e.target.value)}
                      placeholder="Ej. REF-948201"
                      className="tabular-nums w-full px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
                    />
                    {paymentErrors.transferReference && (
                      <p className="text-xs text-red-400 mt-1">{paymentErrors.transferReference}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Academic Payment Simulation Selector */}
              <div className="p-3.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-secondary)]">
                  Resultado de simulación académica:
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSimulatedResult('approved')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      simulatedResult === 'approved'
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                        : 'text-[var(--text-muted)] border border-[var(--border-color)]'
                    }`}
                  >
                    Aprobado
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimulatedResult('declined')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      simulatedResult === 'declined'
                        ? 'bg-red-500/20 text-red-400 border border-red-500/40'
                        : 'text-[var(--text-muted)] border border-[var(--border-color)]'
                    }`}
                  >
                    Rechazado
                  </button>
                </div>
              </div>

              {submitError && (
                <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-400" role="alert">
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold text-sm uppercase tracking-wider rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Procesando pago...' : `Pagar ${formatCOP(total)}`}
              </button>
            </form>
          )}
        </div>

        {/* Order Summary */}
        <aside className="lg:col-span-5">
          <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6 space-y-4 sticky top-24">
            <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)]">
              Resumen del pedido
            </h2>
            <div className="divide-y divide-[var(--border-color)] max-h-72 overflow-y-auto pr-1">
              {items.map((item, idx) => (
                <div
                  key={`${item.productId || item.name}-${idx}`}
                  className="py-3 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--text-primary)] truncate">
                      {item.name}
                    </p>
                    <p className="tabular-nums text-xs text-[var(--text-muted)]">
                      Cant: {item.quantity} × {formatCOP(item.price)}
                    </p>
                  </div>
                  <span className="tabular-nums font-semibold text-[var(--text-primary)] shrink-0">
                    {formatCOP(item.price * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-[var(--border-color)] space-y-2 text-sm">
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
              <div className="flex justify-between items-baseline pt-2 border-t border-[var(--border-color)]">
                <span className="font-bold text-[var(--text-primary)]">Total</span>
                <span className="tabular-nums font-['Barlow_Condensed',sans-serif] font-black text-3xl text-[var(--brand-text)]">
                  {formatCOP(total)}
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
