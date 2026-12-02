import { useState } from 'react';
import type { AppState, AppActions } from '../App';
import { isValidEmail, EMAIL_FORMAT_ERROR } from '../utils/emailValidation';
import { isValidNewPassword, PASSWORD_POLICY_ERROR } from '../utils/passwordPolicy';
import GoogleAuthButton from '../components/GoogleAuthButton';
import type { GoogleAccountProfile } from '../config/firebase';

interface Props {
  state: AppState;
  actions: AppActions;
}

export default function RegisterView({ actions }: Props) {
  const { navigate, register, verifyEmail, resendVerification, loginWithGoogle } = actions;
  const [name, setName] = useState('');
  const [document, setDocument] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Step 2: Email verification
  const [verificationStep, setVerificationStep] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [verificationCodeInput, setVerificationCodeInput] = useState('');
  const [previewCode, setPreviewCode] = useState<string | undefined>(undefined);
  const [infoMsg, setInfoMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    const cleanName = name.trim();
    const cleanDoc = document.replace(/\D/g, '');
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || !cleanDoc || !cleanEmail || !password) {
      setError('Todos los campos son obligatorios.');
      return;
    }
    if (cleanDoc.length < 5 || cleanDoc.length > 20) {
      setError('El número de documento debe tener entre 5 y 20 dígitos.');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError(EMAIL_FORMAT_ERROR);
      return;
    }
    if (!isValidNewPassword(password)) {
      setError(PASSWORD_POLICY_ERROR);
      return;
    }
    if (password !== confirm) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    if (!acceptedTerms) {
      setError('Debes aceptar los términos y condiciones para crear tu cuenta.');
      return;
    }

    setLoading(true);
    const result = await register({
      name: cleanName,
      document: cleanDoc,
      email: cleanEmail,
      password,
      acceptedTerms,
    });
    setLoading(false);

    if (result.ok) {
      setRegisteredEmail(cleanEmail);
      setPreviewCode(result.verificationCode);
      setVerificationStep(true);
      setInfoMsg(
        result.emailSent
          ? `Enviamos un código de verificación a ${cleanEmail}. El código vence en 30 minutos.`
          : `Cuenta creada en estado pendiente. Ingresa el código de verificación para activarla (vence en 30 minutos).`,
      );
      return;
    }

    setError(result.error || 'No se pudo completar el registro.');
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    const cleanCode = verificationCodeInput.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      setError('Ingresa el código de verificación de 6 dígitos.');
      return;
    }

    setLoading(true);
    const result = await verifyEmail(registeredEmail, cleanCode);
    setLoading(false);

    if (result.ok) {
      navigate('login');
    } else {
      setError(result.error || 'Código de verificación incorrecto o expirado.');
    }
  };

  const handleResend = async () => {
    setError('');
    setInfoMsg('');
    const result = await resendVerification(registeredEmail);
    if (result.ok) {
      setPreviewCode(result.verificationCode);
      setInfoMsg('Generamos un nuevo código de verificación válido por 30 minutos.');
    } else {
      setError(result.error || 'No pudimos reenviar el código.');
    }
  };

  const handleGoogleSuccess = async (account: GoogleAccountProfile) => {
    setError('');
    const ok = await loginWithGoogle(account);
    if (ok) {
      const returnTo = localStorage.getItem('tuki-auth-return');
      if (returnTo === 'checkout') {
        localStorage.removeItem('tuki-auth-return');
        navigate('checkout');
      } else {
        navigate('catalog');
      }
    } else {
      setError('No se pudo completar el registro con Google.');
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <button
          onClick={() => navigate('catalog')}
          className="flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm mb-8 transition-colors cursor-pointer"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Volver al catálogo
        </button>

        {verificationStep ? (
          <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-6">
            <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-3xl uppercase text-[var(--text-primary)] mb-2">
              Verifica tu correo
            </h1>
            <p className="text-[var(--text-secondary)] text-sm mb-4">
              {infoMsg}
            </p>

            {previewCode && (
              <div className="mb-4 p-3 bg-[var(--surface-subtle)] border border-[var(--border-color)] rounded-xl">
                <p className="text-xs text-[var(--text-secondary)]">
                  Código de verificación de prueba:{' '}
                  <span className="tabular-nums font-bold text-[var(--brand-text)] tracking-widest">
                    {previewCode}
                  </span>
                </p>
              </div>
            )}

            <form onSubmit={handleVerifySubmit} className="space-y-4">
              <div>
                <label className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                  Código de verificación (6 dígitos)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={verificationCodeInput}
                  onChange={(e) => setVerificationCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="tabular-nums tracking-widest text-center w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-base focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>

              {error && <p className="text-red-400 text-xs" role="alert">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Verificando...' : 'Activar cuenta'}
              </button>

              <div className="flex items-center justify-between text-xs pt-2">
                <button
                  type="button"
                  onClick={() => void handleResend()}
                  className="text-[var(--brand-text)] hover:underline cursor-pointer"
                >
                  Reenviar código
                </button>
                <button
                  type="button"
                  onClick={() => navigate('login')}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Ir a iniciar sesión
                </button>
              </div>
            </form>
          </div>
        ) : (
          <>
            <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)] mb-2">
              Crear cuenta
            </h1>
            <p className="text-[var(--text-secondary)] text-sm mb-6">
              ¿Ya tienes cuenta?{' '}
              <button
                onClick={() => navigate('login')}
                className="text-[var(--brand-text)] hover:underline font-medium cursor-pointer"
              >
                Iniciar sesión
              </button>
            </p>

            <div className="mb-4">
              <GoogleAuthButton label="Registrarse con Google" onSuccess={handleGoogleSuccess} />
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                  Nombre completo
                </label>
                <input
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Tu nombre completo"
                  className="w-full px-4 py-3 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-sm focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                  Número de documento / Cédula
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={document}
                  onChange={(e) => setDocument(e.target.value.replace(/\D/g, '').slice(0, 20))}
                  placeholder="Ej. 1020304050"
                  className="tabular-nums w-full px-4 py-3 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-sm focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>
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
                <input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres, mayús, minús, número y símbolo"
                  className="w-full px-4 py-3 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-sm focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                  Confirmar contraseña
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Repite la contraseña"
                  className="w-full px-4 py-3 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-sm focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="accent-[var(--brand-action)] w-4 h-4 mt-0.5 shrink-0"
                />
                <span>
                  Acepto los{' '}
                  <button
                    type="button"
                    onClick={() => setShowTermsModal(true)}
                    className="text-[var(--brand-text)] underline hover:opacity-80 cursor-pointer"
                  >
                    términos y condiciones de uso y tratamiento de datos
                  </button>{' '}
                  de Bike Store.
                </span>
              </label>

              {error && <p className="text-red-400 text-xs" role="alert">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold rounded-xl transition-colors disabled:bg-[#2B3032] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed tracking-wide cursor-pointer"
              >
                {loading ? 'Creando cuenta...' : 'Registrarse'}
              </button>
            </form>
          </>
        )}
      </div>

      {showTermsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl w-full max-w-md p-6">
            <h2 className="font-['Barlow_Condensed',sans-serif] font-bold text-2xl uppercase text-[var(--text-primary)] mb-3">
              Términos y Condiciones · Bike Store
            </h2>
            <div className="space-y-2.5 text-xs text-[var(--text-secondary)] max-h-64 overflow-y-auto pr-1">
              <p>
                1. Bike Store · TUKI BIKES utiliza tus datos personales (nombre, número de documento y correo) únicamente para la gestión de pedidos, envíos y seguridad de tu cuenta.
              </p>
              <p>
                2. El registro requiere verificación de correo mediante código temporal válido por 30 minutos antes de activar la cuenta.
              </p>
              <p>
                3. Los pagos disponibles en la plataforma (Tarjeta, PSE y Transferencia) operan bajo entorno académico simulado sin almacenar códigos CVV ni datos bancarios sensibles.
              </p>
              <p>
                4. Puedes solicitar la actualización de tus datos desde la sección Mi Cuenta en cualquier momento.
              </p>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-color)] rounded-lg cursor-pointer"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setAcceptedTerms(true);
                  setShowTermsModal(false);
                }}
                className="px-4 py-2 text-xs font-bold bg-[var(--brand-action)] text-[#0B0D0E] rounded-lg cursor-pointer"
              >
                Aceptar términos
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
