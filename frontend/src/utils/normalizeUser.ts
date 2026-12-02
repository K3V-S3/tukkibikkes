import type { AccountStatus, User, UserRole } from '../types';

export function getUserInitials(name?: string | null): string {
  if (!name || typeof name !== 'string') return 'U';
  const clean = name.trim();
  return clean ? clean.charAt(0).toUpperCase() : 'U';
}

export function normalizeUser(raw: unknown): User {
  if (!raw || typeof raw !== 'object') {
    return {
      id: `u_${Date.now()}`,
      name: 'Cliente Bike Store',
      document: '',
      email: 'cliente@bikestore.co',
      role: 'customer',
      active: true,
      accountStatus: 'active',
      createdAt: new Date().toISOString().slice(0, 10),
      orders: 0,
      totalSpent: 0,
    };
  }

  const obj = raw as Record<string, unknown>;
  const email = (typeof obj.email === 'string' ? obj.email.trim().toLowerCase() : '') || 'cliente@bikestore.co';
  const rawName = typeof obj.name === 'string' ? obj.name.trim() : '';
  const fallbackName = email.includes('@') ? email.split('@')[0] : 'Cliente Bike Store';
  const name = rawName || fallbackName || 'Cliente Bike Store';
  const document = typeof obj.document === 'string' ? obj.document.trim() : '';

  let createdAt =
    typeof obj.createdAt === 'string' && obj.createdAt
      ? obj.createdAt
      : typeof obj.created_at === 'string' && obj.created_at
        ? obj.created_at
        : '';

  if (!createdAt || createdAt.length < 10) {
    createdAt = new Date().toISOString().slice(0, 10);
  } else {
    createdAt = createdAt.slice(0, 10);
  }

  const role: UserRole = obj.role === 'admin' ? 'admin' : 'customer';
  const active = obj.active !== false;
  const accountStatus: AccountStatus =
    obj.accountStatus === 'pending' || obj.accountStatus === 'active' || obj.accountStatus === 'inactive'
      ? obj.accountStatus
      : active
        ? 'active'
        : 'inactive';

  const lastAccessAt = typeof obj.lastAccessAt === 'string' && obj.lastAccessAt ? obj.lastAccessAt : undefined;

  const orders =
    typeof obj.orders === 'number' && !Number.isNaN(obj.orders)
      ? obj.orders
      : typeof obj.order_count === 'number' && !Number.isNaN(obj.order_count)
        ? obj.order_count
        : 0;

  const totalSpent =
    typeof obj.totalSpent === 'number' && !Number.isNaN(obj.totalSpent)
      ? obj.totalSpent
      : typeof obj.paidSpent === 'number' && !Number.isNaN(obj.paidSpent)
        ? obj.paidSpent
        : 0;

  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `u_${Date.now()}`,
    name,
    document,
    email,
    role,
    active,
    accountStatus,
    createdAt,
    lastAccessAt,
    orders,
    totalSpent,
  };
}
