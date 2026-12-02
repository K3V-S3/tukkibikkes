import { useMemo, useState } from 'react';
import type { AppState, AppActions } from '../../App';
import type { User, UserRole } from '../../types';
import { formatCOP } from '../../utils/currency';

interface Props {
  state: AppState;
  actions: AppActions;
}

const ACCOUNT_STATUS_META = {
  active: { label: 'Activo', cls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' },
  pending: { label: 'Pendiente', cls: 'bg-amber-500/10 text-amber-400 border-amber-500/30' },
  inactive: { label: 'Inactivo', cls: 'bg-red-500/10 text-red-400 border-red-500/30' },
};

export default function UsersAdminView({ state, actions }: Props) {
  const { users, currentUser } = state;
  const { updateUser, refreshAdminUsers } = actions;

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending' | 'inactive'>('all');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<{
    user: User;
    updates: Partial<User>;
    title: string;
    description: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      const effStatus = u.accountStatus || (u.active ? 'active' : 'inactive');
      if (statusFilter !== 'all' && effStatus !== statusFilter) return false;
      if (q) {
        const hay = `${u.name} ${u.email} ${u.document || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, search, roleFilter, statusFilter]);

  const isPrimaryAdmin = (u: User) =>
    u.id === 'u1' ||
    u.id === 'usr_admin_tuki' ||
    u.email.toLowerCase() === 'admints@tukibikes.com';

  const requestRoleChange = (user: User, nextRole: UserRole) => {
    setNotice(null);
    if (user.role === nextRole) return;
    if (currentUser && user.id === currentUser.id) {
      setNotice({ ok: false, text: 'No puedes cambiar el rol de tu propia cuenta.' });
      return;
    }
    if (isPrimaryAdmin(user)) {
      setNotice({ ok: false, text: 'No se puede modificar el administrador principal.' });
      return;
    }
    setPendingConfirm({
      user,
      updates: { role: nextRole },
      title: `Cambiar rol de ${user.name}`,
      description: `¿Confirmas asignar el rol de ${nextRole === 'admin' ? 'Administrador' : 'Cliente'} a ${user.email}?`,
    });
  };

  const requestStatusToggle = (user: User) => {
    setNotice(null);
    if (currentUser && user.id === currentUser.id) {
      setNotice({ ok: false, text: 'No puedes desactivar tu propia cuenta.' });
      return;
    }
    if (isPrimaryAdmin(user)) {
      setNotice({ ok: false, text: 'No se puede desactivar el administrador principal.' });
      return;
    }
    const nextActive = !user.active;
    setPendingConfirm({
      user,
      updates: { active: nextActive },
      title: nextActive ? `Activar cuenta de ${user.name}` : `Desactivar cuenta de ${user.name}`,
      description: nextActive
        ? `La cuenta ${user.email} recuperará el acceso a la tienda.`
        : `La cuenta ${user.email} quedará bloqueada y se cerrarán sus sesiones activas.`,
    });
  };

  const handleConfirmAction = async () => {
    if (!pendingConfirm) return;
    setSaving(true);
    const res = await updateUser(pendingConfirm.user.id, pendingConfirm.updates);
    setSaving(false);
    setPendingConfirm(null);
    setNotice({
      ok: res.ok,
      text: res.ok
        ? res.message || 'Usuario actualizado correctamente.'
        : res.error || 'No se pudo actualizar el usuario.',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--brand-text)]">
            Administración y seguridad
          </p>
          <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-4xl uppercase text-[var(--text-primary)] mt-1">
            Usuarios y roles ({users.length})
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void refreshAdminUsers()}
          className="px-4 py-2 border border-[var(--border-color)] hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--text-primary)] rounded-xl cursor-pointer"
        >
          Actualizar listado
        </button>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl text-xs border flex items-center justify-between ${
            notice.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold cursor-pointer">
            ×
          </button>
        </div>
      )}

      {/* Search by name, email or document + Role/Status filters */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nombre, correo o documento..."
          className="px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
        />
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as typeof roleFilter)}
          className="px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
        >
          <option value="all">Todos los roles</option>
          <option value="customer">Clientes</option>
          <option value="admin">Administradores</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="px-3.5 py-2.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl text-sm text-[var(--text-primary)]"
        >
          <option value="all">Todos los estados</option>
          <option value="active">Activos</option>
          <option value="pending">Pendientes de verificación</option>
          <option value="inactive">Inactivos</option>
        </select>
      </div>

      <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="text-xs uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border-color)]">
            <tr>
              <th className="py-3.5 px-4">Usuario</th>
              <th className="py-3.5 px-3">Documento</th>
              <th className="py-3.5 px-3">Rol</th>
              <th className="py-3.5 px-3">Estado</th>
              <th className="py-3.5 px-3">Último acceso</th>
              <th className="py-3.5 px-3 text-right">Compras</th>
              <th className="py-3.5 px-4 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-color)]">
            {filteredUsers.map((u) => {
              const effStatus = u.accountStatus || (u.active ? 'active' : 'inactive');
              const meta = ACCOUNT_STATUS_META[effStatus] || ACCOUNT_STATUS_META.active;
              const locked = isPrimaryAdmin(u) || u.id === currentUser?.id;

              return (
                <tr key={u.id} className="hover:bg-[var(--surface-subtle)]/40">
                  <td className="py-3 px-4">
                    <p className="font-semibold text-[var(--text-primary)]">{u.name}</p>
                    <p className="text-xs text-[var(--text-muted)]">{u.email}</p>
                  </td>
                  <td className="tabular-nums py-3 px-3 text-xs text-[var(--text-secondary)]">
                    {u.document || '—'}
                  </td>
                  <td className="py-3 px-3">
                    <select
                      value={u.role}
                      disabled={locked}
                      onChange={(e) => requestRoleChange(u, e.target.value as UserRole)}
                      aria-label={`Rol de ${u.name}`}
                      className="px-2.5 py-1.5 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-lg text-xs text-[var(--text-primary)] disabled:opacity-50"
                    >
                      <option value="customer">Cliente</option>
                      <option value="admin">Administrador</option>
                    </select>
                  </td>
                  <td className="py-3 px-3">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${meta.cls}`}>
                      {meta.label}
                    </span>
                  </td>
                  <td className="tabular-nums py-3 px-3 text-xs text-[var(--text-secondary)]">
                    {u.lastAccessAt || u.createdAt}
                  </td>
                  <td className="tabular-nums py-3 px-3 text-right">
                    <p className="text-xs text-[var(--text-primary)] font-semibold">
                      {u.orders} ped.
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {formatCOP(u.totalSpent)}
                    </p>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => requestStatusToggle(u)}
                      className="px-3 py-1.5 border border-[var(--border-color)] hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {u.active ? 'Desactivar' : 'Activar'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {pendingConfirm && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--bg-panel)] border border-[var(--border-color)] rounded-2xl w-full max-w-sm p-6">
            <h2 className="font-['Barlow_Condensed',sans-serif] font-black text-2xl uppercase text-[var(--text-primary)] mb-2">
              {pendingConfirm.title}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] mb-6">
              {pendingConfirm.description}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="px-4 py-2 border border-[var(--border-color)] text-xs font-semibold text-[var(--text-secondary)] rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmAction()}
                className="px-4 py-2 bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] text-xs font-bold rounded-xl cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Aplicando...' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
