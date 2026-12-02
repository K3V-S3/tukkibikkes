import { useState } from 'react';
import type { AppState, AppActions } from '../App';
import { isValidEmail } from '../utils/emailValidation';
import GoogleAuthButton from '../components/GoogleAuthButton';
import type { GoogleAccountProfile } from '../config/firebase';

interface Props {
  state: AppState;
  actions: AppActions;
}

export default function LoginView({ state, actions }: Props) {
  const { navigate, login, loginWithGoogle, verifyEmail, resendVerification, clearFlashNotice } = actions;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Inline verification step when user tries logging into an unverified ('pending') account
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyInfo, setVerifyInfo] = useState('');
  const [verifyPreviewCode, setVerifyPreviewCode] = useState<string | undefined>(undefined);
  const [verifying, setVerifying] = useState(false);

  const redirectAfterLogin = () => {
    const returnTo = localStorage.getItem('tuki-auth-return');
    if (returnTo === 'checkout') {
      localStorage.removeItem('tuki-auth-return');
      navigate('checkout');
    } else {
      navigate('catalog');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setVerifyInfo('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError('Ingresa tu correo electrónico y contraseña.');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError('Ingresa un correo electrónico válido.');
      return;
    }

    setLoading(true);
    const result = await login(cleanEmail, password, rememberMe);
    setLoading(false);

    if (result.ok) {
      redirectAfterLogin();
      return;
    }

    if (result.needsVerification) {
      setPendingVerifyEmail(result.email || cleanEmail);
      setError(result.error || 'Tu cuenta aún no está verificada.');
      return;
    }

    setError(result.error || 'Correo o contraseña incorrectos');
  };

  const handleVerifyAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingVerifyEmail) return;
    setError('');
    setVerifyInfo('');
    if (!verifyCode.trim()) {
      setError('Ingresa el código de verificación de 6 dígitos.');
      return;
    }
    setVerifying(true);
    const res = await verifyEmail(pendingVerifyEmail, verifyCode);
    setVerifying(false);
    if (res.ok) {
      setPendingVerifyEmail(null);
      setVerifyCode('');
      setVerifyPreviewCode(undefined);
      setVerifyInfo('Cuenta verificada. Ya puedes iniciar sesión con tu contraseña.');
    } else {
      setError(res.error || 'Código de verificación inválido o expirado.');
    }
  };

  const handleResendCode = async () => {
    if (!pendingVerifyEmail) return;
    setError('');
    setVerifyInfo('');
    const res = await resendVerification(pendingVerifyEmail);
    if (res.ok) {
      setVerifyPreviewCode(res.verificationCode);
      setVerifyInfo('Enviamos un nuevo código de verificación (válido por 30 minutos).');
    } else {
      setError(res.error || 'No se pudo reenviar el código.');
    }
  };

  const handleGoogleSuccess = async (account: GoogleAccountProfile) => {
    setError('');
    const ok = await loginWithGoogle(account);
    if (ok) {
      redirectAfterLogin();
    } else {
      setError('No pudimos completar el inicio de sesión con Google.');
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] flex">
      {/* Left visual panel */}
      <div className="hidden lg:block lg:w-1/2 relative overflow-hidden">
        <img
          src="/images/login-cycling.jpg"
          alt="Ciclista Bike Store"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-primary)] via-[var(--bg-primary)]/45 to-transparent flex flex-col justify-end p-12">
          <span className="text-[var(--brand-text)] text-xs font-semibold tracking-widest uppercase mb-2">
            Bike Store · TUKI BIKES
          </span>
          <h2 className="font-['Barlow_Condensed',sans-serif] font-black text-5xl uppercase text-white leading-none">
            Tu bicicleta te espera
          </h2>
          <p className="text-[var(--text-secondary)] text-sm mt-3 max-w-sm">
            Accede a tu cuenta para gestionar pedidos, revisar tus compras y completar envíos de forma segura.
          </p>
        </div>
      </div>

      {/* Right form */}
      <div className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <button
            onClick={() => {
              clearFlashNotice();
              navigate('catalog');
            }}
            className="flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm mb-8 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
            Volver al catálogo
          </button>

          <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)] mb-2">
            Iniciar sesión
          </h1>
          <p className="text-[var(--text-secondary)] text-sm mb-6">
            ¿No tienes cuenta?{' '}
            <button
              onClick={() => {
                clearFlashNotice();
                navigate('register');
              }}
              className="text-[var(--brand-text)] hover:underline font-medium cursor-pointer"
            >
              Crear cuenta
            </button>
          </p>

          {state.flashNotice && (
            <div className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-start justify-between gap-2">
              <p className="text-emerald-400 text-xs">{state.flashNotice}</p>
              <button
                type="button"
                onClick={clearFlashNotice}
                className="text-emerald-400/70 hover:text-emerald-300 text-xs font-bold cursor-pointer"
                aria-label="Cerrar aviso"
              >
                ×
              </button>
            </div>
          )}

          {verifyInfo && (
            <div className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl">
              <p className="text-emerald-400 text-xs">{verifyInfo}</p>
            </div>
          )}

          {pendingVerifyEmail ? (
            <form onSubmit={handleVerifyAccount} className="space-y-4 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-5">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wider mb-1">
                  Verifica tu correo electrónico
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Tu cuenta (<span className="text-[var(--text-primary)] font-medium">{pendingVerifyEmail}</span>) requiere verificación antes de iniciar sesión. El código vence en 30 minutos.
                </p>
              </div>

              {verifyPreviewCode && (
                <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border-color)] rounded-xl">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Código de verificación generado:{' '}
                    <span className="tabular-nums font-bold text-[var(--brand-text)] tracking-widest">
                      {verifyPreviewCode}
                    </span>
                  </p>
                </div>
              )}

              <div>
                <label className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                  Código de 6 dígitos
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="tabular-nums tracking-widest text-center w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-base focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>

              {error && <p className="text-red-400 text-xs">{error}</p>}

              <button
                type="submit"
                disabled={verifying}
                className="w-full py-3 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
              >
                {verifying ? 'Verificando...' : 'Verificar cuenta'}
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => void handleResendCode()}
                  className="text-[var(--brand-text)] hover:underline cursor-pointer"
                >
                  Reenviar código
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingVerifyEmail(null);
                    setError('');
                  }}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Volver al formulario
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="mb-4">
                <GoogleAuthButton label="Ingresar con Google" onSuccess={handleGoogleSuccess} />
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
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
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                    Contraseña
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-4 py-3 pr-11 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-sm focus:outline-none focus:border-[var(--brand-action)]/50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showPassword ? 'Ocultar' : 'Ver'}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="accent-[var(--brand-action)] w-4 h-4 rounded"
                    />
                    Recordar sesión
                  </label>
                  <button
                    type="button"
                    onClick={() => navigate('forgot-password')}
                    className="text-[var(--text-secondary)] hover:text-[var(--brand-text)] transition-colors cursor-pointer"
                  >
                    ¿Olvidaste tu contraseña?
                  </button>
                </div>

                {error && <p className="text-red-400 text-xs" role="alert">{error}</p>}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold rounded-xl transition-colors disabled:bg-[#2B3032] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed tracking-wide cursor-pointer"
                >
                  {loading ? 'Ingresando...' : 'Ingresar'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
