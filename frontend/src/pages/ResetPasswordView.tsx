import { useState } from 'react'
import type { AppActions, AppState } from '../App'
import { isValidNewPassword, PASSWORD_POLICY_ERROR } from '../utils/passwordPolicy'

interface Props {
  state: AppState
  actions: AppActions
  token: string
}

export default function ResetPasswordView({ actions, token }: Props) {
  const { navigate, resetPassword } = actions
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [complete, setComplete] = useState(false)

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    if (!token) {
      setError('El enlace no es válido o ya venció. Solicita uno nuevo.')
      return
    }
    if (!isValidNewPassword(password)) {
      setError(PASSWORD_POLICY_ERROR)
      return
    }
    if (password !== confirmation) {
      setError('Las contraseñas no coinciden.')
      return
    }

    setLoading(true)
    const succeeded = await resetPassword(token, password)
    setLoading(false)
    if (succeeded) {
      setComplete(true)
      setPassword('')
      setConfirmation('')
    } else {
      setError('El enlace no es válido o ya venció. Solicita uno nuevo.')
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <button
          onClick={() => navigate('login')}
          className="flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm mb-8 transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Volver al inicio de sesión
        </button>

        {complete ? (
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
              Ya puedes iniciar sesión con tu nueva contraseña. Por seguridad, tendrás que volver a iniciar sesión en todos tus dispositivos.
            </p>
            <button
              onClick={() => navigate('login')}
              className="px-8 py-3 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold rounded-xl transition-colors"
            >
              Ir a iniciar sesión
            </button>
          </div>
        ) : (
          <>
            <div className="mb-8">
              <div className="w-14 h-14 bg-[var(--brand-action)]/10 rounded-2xl flex items-center justify-center mb-4">
                <svg className="w-7 h-7 text-[var(--brand-text)]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0110 0v4" />
                </svg>
              </div>
              <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)] mb-2">
                Nueva contraseña
              </h1>
              <p className="text-[var(--text-secondary)] text-sm">
                {PASSWORD_POLICY_ERROR}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <label className="block">
                  <span className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                    Nueva contraseña
                  </span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={128}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full px-4 py-3 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-sm focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </label>
              <label className="block">
                  <span className="block text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-widest mb-1.5">
                    Confirmar contraseña
                  </span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={128}
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  className="w-full px-4 py-3 bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-xl text-[var(--text-primary)] text-sm focus:outline-none focus:border-[var(--brand-action)]/50"
                />
              </label>

              {error && <p className="text-red-400 text-sm" role="alert">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] font-bold rounded-xl transition-colors disabled:bg-[#2B3032] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed tracking-wide"
              >
                {loading ? 'Actualizando...' : 'Guardar nueva contraseña'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
