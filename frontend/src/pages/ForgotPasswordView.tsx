import { useState } from 'react';
import type { AppState, AppActions } from '../App';
import { isValidEmail, EMAIL_FORMAT_ERROR } from '../utils/emailValidation';
import { isValidNewPassword, PASSWORD_POLICY_ERROR } from '../utils/passwordPolicy';

interface Props {
  state: AppState;
  actions: AppActions;
}

export default function ForgotPasswordView({ actions }: Props) {
  const { navigate, requestPasswordReset, resetPassword } = actions;
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'request' | 'verify' | 'done'>('request');
  const [code, setCode] = useState('');
  const [previewCode, setPreviewCode] = useState<string | undefined>(undefined);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusMessage('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Ingresa el correo electrónico de tu cuenta.');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError(EMAIL_FORMAT_ERROR);
      return;
    }

    setLoading(true);
    const result = await requestPasswordReset(cleanEmail);
    setLoading(false);

    if (!result.ok) {
      setError(result.error || 'No pudimos procesar la solicitud. Inténtalo de nuevo.');
      return;
    }

    setPreviewCode(result.verificationCode);
    setStatusMessage(
      result.message ||
        'Si la cuenta existe, enviaremos instrucciones con un código de verificación a tu correo.',
    );
    setStep('verify');
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanCode = code.trim();
    if (!cleanCode) {
      setError('Ingresa el código de verificación recibido.');
      return;
    }
    if (!isValidNewPassword(newPassword)) {
      setError(PASSWORD_POLICY_ERROR);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setLoading(true);
    const ok = await resetPassword(cleanCode, newPassword, email.trim().toLowerCase());
    setLoading(false);

    if (ok) {
      setStep('done');
    } else {
      setError('El código es inválido o venció (vigencia de 30 minutos). Solicita uno nuevo.');
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <button
          onClick={() => navigate('login')}
          className="flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm mb-8 transition-colors cursor-pointer"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Volver al inicio de sesión
        </button>

        {step === 'done' ? (
          <div className="text-center">
            <div className="w-20 h-20 bg-emerald-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
              <svg className="w-10 h-10 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)] mb-3">
              Contraseña actualizada
            </h1>
            <p className="text-[var(--text-secondary)] text-sm mb-8">
              Tu nueva contraseña quedó guardada y todas las sesiones anteriores fueron cerradas por seguridad.
            </p>
            <button
              onClick={() => navigate('login')}
              className="px-8 py-3 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold rounded-xl transition-colors cursor-pointer"
            >
              Ir a iniciar sesión
            </button>
          </div>
        ) : step === 'verify' ? (
          <div>
            <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-3xl uppercase text-[var(--text-primary)] mb-2">
              Verifica tu código
            </h1>
            <p className="text-[var(--text-secondary)] text-sm mb-4">
              {statusMessage} Este código vence en 30 minutos.
            </p>

            {previewCode && (
              <div className="mb-4 p-3 bg-[var(--surface-subtle)] border border-[var(--border-color)] rounded-xl">
                <p className="text-xs text-[var(--text-secondary)]">
                  Código temporal generado:{' '}
                  <span className="tabular-nums font-bold text-[var(--brand-text)] tracking-widest">
                    {previewCode}
                  </span>
                </p>
              </div>
            )}

            <form onSubmit={handleResetSubmit} className="space-y-4">
              <div>
                <label className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                  Código de verificación
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="tabular-nums tracking-widest text-center w-full px-4 py-3 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-base focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                  Nueva contraseña
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres, mayús, minús, número y símbolo"
                  className="w-full px-4 py-3 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-sm focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                  Confirmar nueva contraseña
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repite la contraseña"
                  className="w-full px-4 py-3 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-sm focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>

              {error && <p className="text-red-400 text-xs" role="alert">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Actualizando...' : 'Guardar nueva contraseña'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep('request');
                  setError('');
                }}
                className="w-full text-center text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer pt-1"
              >
                Solicitar otro código
              </button>
            </form>
          </div>
        ) : (
          <div>
            <div className="mb-8">
              <div className="w-14 h-14 bg-[var(--brand-action)]/10 rounded-2xl flex items-center justify-center mb-4">
                <svg className="w-7 h-7 text-[var(--brand-text)]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0110 0v4" />
                </svg>
              </div>
              <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)] mb-2">
                Recuperar acceso
              </h1>
              <p className="text-[var(--text-secondary)] text-sm">
                Ingresa tu correo registrado y te enviaremos un código temporal de verificación válido por 30 minutos.
              </p>
            </div>

            <form onSubmit={handleRequestSubmit} className="space-y-4">
              <div>
                <label className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                  Correo electrónico
                </label>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  className="w-full px-4 py-3 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-sm focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>

              {error && <p className="text-red-400 text-xs" role="alert">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold rounded-xl transition-colors disabled:bg-[#2B3032] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed tracking-wide cursor-pointer"
              >
                {loading ? 'Enviando...' : 'Enviar código de recuperación'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
