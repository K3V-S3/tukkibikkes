import { useState } from 'react';
import { signInWithGooglePopup, type GoogleAccountProfile } from '../config/firebase';

interface Props {
  label?: string;
  onSuccess: (account: GoogleAccountProfile) => Promise<void> | void;
}

export default function GoogleAuthButton({ label = 'Continuar con Google', onSuccess }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGoogleClick = async () => {
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const account = await signInWithGooglePopup();
      await onSuccess(account);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        // User closed the popup intentionally
        setError('');
      } else if (code === 'auth/popup-blocked') {
        setError('El navegador bloqueó la ventana emergente de Google. Permite las ventanas emergentes e inténtalo de nuevo.');
      } else if (code === 'auth/unauthorized-domain') {
        setError('Este dominio aún no está autorizado en Firebase Authentication (Authorized Domains).');
      } else {
        setError('No se pudo iniciar sesión con Google. Inténtalo nuevamente.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        disabled={loading}
        onClick={() => void handleGoogleClick()}
        className="w-full flex items-center justify-center gap-3 py-3 px-4 bg-[var(--bg-panel)] hover:bg-[var(--surface-subtle)] border border-[var(--border-color)] hover:border-[var(--text-muted)] text-[var(--text-primary)] font-semibold text-sm rounded-xl transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
      >
        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
          />
          <path
            fill="#FBBC05"
            d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
          />
        </svg>
        <span>{loading ? 'Conectando con Google...' : label}</span>
      </button>

      {error && (
        <div className="mt-2 p-2.5 bg-red-500/10 border border-red-500/20 rounded-lg">
          <p className="text-red-400 text-xs">{error}</p>
        </div>
      )}

      <div className="relative flex items-center py-2 mt-2">
        <div className="flex-grow border-t border-[var(--border-color)]" />
        <span className="shrink-0 mx-3 text-[var(--text-muted)] text-xs uppercase tracking-widest">
          o con tu correo
        </span>
        <div className="flex-grow border-t border-[var(--border-color)]" />
      </div>
    </div>
  );
}
