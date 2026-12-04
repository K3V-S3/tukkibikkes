import { useCallback, useEffect, useState } from 'react';
import type {
  CartItem,
  Order,
  OrderStatus,
  PaymentMethodCode,
  Product,
  Review,
  User,
} from './types';
import { INITIAL_ORDERS, INITIAL_PRODUCTS, INITIAL_REVIEWS, INITIAL_USERS } from './data';
import { isValidEmail } from './utils/emailValidation';
import { isValidNewPassword, PASSWORD_POLICY_ERROR } from './utils/passwordPolicy';
import { resolveProductPricing } from './utils/promotions';
import { smoothScrollToY } from './utils/smoothScroll';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import HomeView from './components/HomeView';
import CatalogView from './components/CatalogView';
import ProductDetailView from './components/ProductDetailView';
import CartView from './components/CartView';
import CheckoutView from './components/CheckoutView';
import OrderConfirmView from './components/OrderConfirmView';
import AccountView from './components/AccountView';
import LoginView from './components/LoginView';
import AdminDashboardView from './components/admin/AdminDashboardView';
import ProductsAdminView from './components/admin/ProductsAdminView';
import OrdersAdminView from './components/admin/OrdersAdminView';
import UsersAdminView from './components/admin/UsersAdminView';
import InfoPageView, { type InfoPageKey } from './components/InfoPageView';

export type RouteKey =
  | 'home'
  | 'catalog'
  | 'product-detail'
  | 'cart'
  | 'checkout'
  | 'order-confirm'
  | 'account'
  | 'login'
  | 'admin'
  | 'admin-products'
  | 'admin-orders'
  | 'admin-users'
  | 'info-about'
  | 'info-contact'
  | 'info-shipping'
  | 'info-returns'
  | 'info-faq'
  | 'info-terms'
  | 'info-privacy';

export type ThemeMode = 'dark' | 'light';

export interface AppState {
  route: RouteKey;
  selectedProductId: string | null;
  catalogCategory: string;
  catalogSearch: string;
  theme: ThemeMode;
  currentUser: User | null;
  users: User[];
  products: Product[];
  reviews: Review[];
  cart: CartItem[];
  orders: Order[];
  lastOrderId: string | null;
  pendingPayOrderId: string | null;
  loading: boolean;
  backendOnline: boolean;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  needsVerification?: boolean;
  email?: string;
}

export interface PlaceOrderInput {
  method: PaymentMethodCode;
  shipping: {
    name: string;
    email: string;
    phone: string;
    city: string;
    neighborhood?: string;
    address: string;
    notes?: string;
  };
  mode: 'pay' | 'pending';
  simulatedResult?: 'approved' | 'declined';
}

export interface AppActions {
  navigate: (route: RouteKey, productId?: string | null) => void;
  openCatalogWith: (opts: { category?: string; search?: string }) => void;
  toggleTheme: () => void;
  login: (email: string, password: string) => Promise<ActionResult>;
  loginWithGoogle: (profile: { name: string; email: string }) => Promise<ActionResult>;
  register: (data: {
    name: string;
    email: string;
    document?: string;
    password: string;
  }) => Promise<ActionResult>;
  verifyEmail: (email: string, code: string) => Promise<ActionResult>;
  resendVerificationCode: (email: string) => Promise<ActionResult>;
  requestPasswordReset: (email: string) => Promise<ActionResult>;
  confirmPasswordReset: (
    code: string,
    newPassword: string,
    email?: string,
  ) => Promise<ActionResult>;
  logout: () => Promise<void>;
  updateProfile: (data: {
    name: string;
    email: string;
    document?: string;
  }) => Promise<ActionResult>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<ActionResult>;
  addToCart: (productId: string, quantity?: number) => Promise<ActionResult>;
  updateCartQuantity: (productId: string, quantity: number) => Promise<ActionResult>;
  removeFromCart: (productId: string) => Promise<ActionResult>;
  clearCart: () => Promise<ActionResult>;
  placeOrder: (input: PlaceOrderInput) => Promise<ActionResult>;
  payPendingOrder: (
    orderId: string,
    method: PaymentMethodCode,
    simulatedResult?: 'approved' | 'declined',
  ) => Promise<ActionResult>;
  cancelOrder: (orderId: string) => Promise<ActionResult>;
  startPayPendingOrder: (orderId: string) => void;
  addReview: (
    productId: string,
    rating: number,
    comment: string,
    media?: string[],
  ) => Promise<ActionResult>;
  addProduct: (data: Partial<Product>) => Promise<ActionResult>;
  updateProduct: (productId: string, patch: Partial<Product>) => Promise<ActionResult>;
  toggleProductActive: (productId: string) => Promise<ActionResult>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<ActionResult>;
  toggleUserActive: (userId: string) => Promise<ActionResult>;
  updateUserRole: (userId: string, role: 'admin' | 'customer') => Promise<ActionResult>;
  refreshBootstrap: () => Promise<void>;
}

const SESSION_TOKEN_KEY = 'tuki_session_token_v1';
const GUEST_CART_KEY = 'tuki_guest_cart_v1';
const THEME_KEY = 'tuki_theme_v1';

function readStoredToken(): string {
  try {
    return localStorage.getItem(SESSION_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function writeStoredToken(token: string) {
  try {
    if (token) {
      localStorage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function readGuestCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(GUEST_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeGuestCart(items: CartItem[]) {
  try {
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

function mergeProductPatch(base: Product, patch: Partial<Product>): Product {
  const next: Product = {
    ...base,
    ...patch,
  };

  if ('promoType' in patch) {
    next.promoType = patch.promoType ?? null;
    if (patch.promoType === null) {
      next.discountPercent = undefined;
      next.specialPrice = undefined;
      next.promoStartDate = undefined;
      next.promoEndDate = undefined;
      next.originalPrice = undefined;
    }
  }

  return next;
}

const ADMIN_ONLY_ROUTES: RouteKey[] = [
  'admin',
  'admin-products',
  'admin-orders',
  'admin-users',
];

export function App() {
  const [route, setRoute] = useState<RouteKey>('home');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [catalogCategory, setCatalogCategory] = useState<string>('all');
  const [catalogSearch, setCatalogSearch] = useState<string>('');
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>(INITIAL_USERS);
  const [products, setProducts] = useState<Product[]>(INITIAL_PRODUCTS);
  const [reviews, setReviews] = useState<Review[]>(INITIAL_REVIEWS);
  const [cart, setCart] = useState<CartItem[]>(() => readGuestCart());
  const [orders, setOrders] = useState<Order[]>(INITIAL_ORDERS);
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);
  const [pendingPayOrderId, setPendingPayOrderId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [backendOnline, setBackendOnline] = useState<boolean>(false);
  const [sessionToken, setSessionToken] = useState<string>(() => readStoredToken());

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.add('theme-light');
      root.classList.remove('dark');
    } else {
      root.classList.remove('theme-light');
      root.classList.add('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    if (!currentUser) {
      writeGuestCart(cart);
    }
  }, [cart, currentUser]);

  useEffect(() => {
    if (ADMIN_ONLY_ROUTES.includes(route) && currentUser?.role !== 'admin') {
      setRoute(currentUser ? 'account' : 'login');
    }
  }, [route, currentUser]);

  const apiFetch = useCallback(
    async (path: string, init: RequestInit = {}, overrideToken?: string) => {
      const headers = new Headers(init.headers || {});
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const tokenToUse = overrideToken !== undefined ? overrideToken : sessionToken;
      if (tokenToUse) {
        headers.set('Authorization', `Bearer ${tokenToUse}`);
      }
      return fetch(path, {
        ...init,
        headers,
        credentials: 'include',
      });
    },
    [sessionToken],
  );

  const persistSessionToken = useCallback((token?: string) => {
    if (typeof token === 'string' && token.trim()) {
      const clean = token.trim();
      setSessionToken(clean);
      writeStoredToken(clean);
    }
  }, []);

  const refreshBootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/bootstrap');
      if (!res.ok) {
        setBackendOnline(false);
        setLoading(false);
        return;
      }
      const data = await res.json();
      setBackendOnline(true);

      if (Array.isArray(data.products) && data.products.length > 0) {
        setProducts(data.products);
      }
      if (Array.isArray(data.reviews)) {
        setReviews(data.reviews);
      }
      if (data.currentUser) {
        setCurrentUser(data.currentUser);
        if (Array.isArray(data.cart)) {
          setCart(data.cart);
        }
        if (Array.isArray(data.orders)) {
          setOrders(data.orders);
        }
      } else {
        setCurrentUser(null);
        setCart(readGuestCart());
      }
      if (Array.isArray(data.users)) {
        setUsers(data.users);
      }
    } catch {
      setBackendOnline(false);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void refreshBootstrap();
  }, [refreshBootstrap]);

  const navigate = useCallback((nextRoute: RouteKey, productId?: string | null) => {
    if (productId !== undefined) {
      setSelectedProductId(productId);
    }
    if (nextRoute !== 'checkout') {
      setPendingPayOrderId(null);
    }
    setRoute(nextRoute);
    smoothScrollToY(0, 560);
  }, []);

  const openCatalogWith = useCallback((opts: { category?: string; search?: string }) => {
    if (opts.category !== undefined) setCatalogCategory(opts.category || 'all');
    if (opts.search !== undefined) setCatalogSearch(opts.search);
    setRoute('catalog');
    smoothScrollToY(0, 560);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const syncGuestCartToServer = useCallback(
    async (token?: string) => {
      const guestItems = readGuestCart();
      if (!guestItems.length) return;
      for (const item of guestItems) {
        try {
          await apiFetch(
            '/api/cart',
            {
              method: 'POST',
              body: JSON.stringify({
                productId: item.product.id,
                quantity: item.quantity,
              }),
            },
            token,
          );
        } catch {
          // ignore item sync error
        }
      }
      writeGuestCart([]);
    },
    [apiFetch],
  );

  const login = useCallback(
    async (email: string, password: string): Promise<ActionResult> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!isValidEmail(cleanEmail) || !password) {
        return { ok: false, error: 'Ingresa un correo y contraseña válidos.' };
      }
      try {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: cleanEmail, password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            ok: false,
            error: data.error || 'Credenciales inválidas.',
            needsVerification: Boolean(data.needsVerification),
            email: data.email || cleanEmail,
          };
        }
        const token = typeof data.sessionToken === 'string' ? data.sessionToken : '';
        if (token) persistSessionToken(token);
        if (data.user) setCurrentUser(data.user);
        if (Array.isArray(data.users)) setUsers(data.users);
        await syncGuestCartToServer(token || undefined);
        await refreshBootstrap();
        return { ok: true };
      } catch {
        return { ok: false, error: 'No se pudo conectar con el servidor.' };
      }
    },
    [apiFetch, persistSessionToken, refreshBootstrap, syncGuestCartToServer],
  );

  const loginWithGoogle = useCallback(
    async (profile: { name: string; email: string }): Promise<ActionResult> => {
      const cleanEmail = profile.email.trim().toLowerCase();
      if (!isValidEmail(cleanEmail)) {
        return { ok: false, error: 'Correo de Google no válido.' };
      }
      try {
        const res = await apiFetch('/api/auth/google', {
          method: 'POST',
          body: JSON.stringify({
            name: profile.name.trim(),
            email: cleanEmail,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || 'No se pudo iniciar sesión con Google.' };
        }
        const token = typeof data.sessionToken === 'string' ? data.sessionToken : '';
        if (token) persistSessionToken(token);
        if (data.user) setCurrentUser(data.user);
        if (Array.isArray(data.users)) setUsers(data.users);
        await syncGuestCartToServer(token || undefined);
        await refreshBootstrap();
        return { ok: true };
      } catch {
        return { ok: false, error: 'No se pudo conectar con el servidor.' };
      }
    },
    [apiFetch, persistSessionToken, refreshBootstrap, syncGuestCartToServer],
  );

  const register = useCallback(
    async (dataInput: {
      name: string;
      email: string;
      document?: string;
      password: string;
    }): Promise<ActionResult> => {
      const cleanName = dataInput.name.trim();
      const cleanEmail = dataInput.email.trim().toLowerCase();
      const cleanDoc = (dataInput.document || '').replace(/\D/g, '');
      if (cleanName.length < 2) {
        return { ok: false, error: 'Ingresa tu nombre completo.' };
      }
      if (!isValidEmail(cleanEmail)) {
        return { ok: false, error: 'Ingresa un correo electrónico válido.' };
      }
      if (!isValidNewPassword(dataInput.password)) {
        return { ok: false, error: PASSWORD_POLICY_ERROR };
      }
      try {
        const res = await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            name: cleanName,
            email: cleanEmail,
            document: cleanDoc,
            password: dataInput.password,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || 'No se pudo completar el registro.' };
        }
        return {
          ok: true,
          message:
            data.message ||
            'Cuenta creada. Revisa tu correo para verificar el código de activación.',
          needsVerification: Boolean(data.needsVerification ?? true),
          email: data.email || cleanEmail,
        };
      } catch {
        return { ok: false, error: 'No se pudo conectar con el servidor.' };
      }
    },
    [apiFetch],
  );

  const verifyEmail = useCallback(
    async (email: string, code: string): Promise<ActionResult> => {
      const cleanEmail = email.trim().toLowerCase();
      const cleanCode = code.trim();
      if (!isValidEmail(cleanEmail) || !cleanCode) {
        return { ok: false, error: 'Ingresa el correo y el código de verificación.' };
      }
      try {
        const res = await apiFetch('/api/auth/verify-email', {
          method: 'POST',
          body: JSON.stringify({ email: cleanEmail, code: cleanCode }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || 'Código de verificación inválido.' };
        }
        const token = typeof data.sessionToken === 'string' ? data.sessionToken : '';
        if (token) persistSessionToken(token);
        if (data.user) setCurrentUser(data.user);
        await syncGuestCartToServer(token || undefined);
        await refreshBootstrap();
        return { ok: true, message: data.message || 'Correo verificado correctamente.' };
      } catch {
        return { ok: false, error: 'No se pudo conectar con el servidor.' };
      }
    },
    [apiFetch, persistSessionToken, refreshBootstrap, syncGuestCartToServer],
  );

  const resendVerificationCode = useCallback(
    async (email: string): Promise<ActionResult> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!isValidEmail(cleanEmail)) {
        return { ok: false, error: 'Ingresa un correo electrónico válido.' };
      }
      try {
        const res = await apiFetch('/api/auth/resend-verification', {
          method: 'POST',
          body: JSON.stringify({ email: cleanEmail }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || 'No se pudo reenviar el código.' };
        }
        return { ok: true, message: data.message || 'Código reenviado.' };
      } catch {
        return { ok: false, error: 'No se pudo conectar con el servidor.' };
      }
    },
    [apiFetch],
  );

  const requestPasswordReset = useCallback(
    async (email: string): Promise<ActionResult> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!isValidEmail(cleanEmail)) {
        return { ok: false, error: 'Ingresa un correo electrónico válido.' };
      }
      try {
        const res = await apiFetch('/api/auth/password-reset/request', {
          method: 'POST',
          body: JSON.stringify({ email: cleanEmail }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || 'No se pudo solicitar el restablecimiento.' };
        }
        return {
          ok: true,
          message:
            data.message ||
            'Si el correo está registrado, recibirás instrucciones para restablecer tu contraseña.',
        };
      } catch {
        return { ok: false, error: 'No se pudo conectar con el servidor.' };
      }
    },
    [apiFetch],
  );

  const confirmPasswordReset = useCallback(
    async (code: string, newPassword: string, email?: string): Promise<ActionResult> => {
      if (!code.trim()) {
        return { ok: false, error: 'Ingresa el código o token de restablecimiento.' };
      }
      if (!isValidNewPassword(newPassword)) {
        return { ok: false, error: PASSWORD_POLICY_ERROR };
      }
      try {
        const res = await apiFetch('/api/auth/password-reset/confirm', {
          method: 'POST',
          body: JSON.stringify({
            code: code.trim(),
            token: code.trim(),
            password: newPassword,
            email: email?.trim().toLowerCase(),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || 'No se pudo actualizar la contraseña.' };
        }
        return {
          ok: true,
          message: data.message || 'Contraseña actualizada correctamente.',
        };
      } catch {
        return { ok: false, error: 'No se pudo conectar con el servidor.' };
      }
    },
    [apiFetch],
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setSessionToken('');
    writeStoredToken('');
    setCurrentUser(null);
    setOrders([]);
    setCart(readGuestCart());
    setRoute('home');
  }, [apiFetch]);

  const updateProfile = useCallback(
    async (dataInput: {
      name: string;
      email: string;
      document?: string;
    }): Promise<ActionResult> => {
      if (!currentUser) return { ok: false, error: 'Inicia sesión para actualizar tu perfil.' };
      try {
        const res = await apiFetch('/api/me', {
          method: 'PATCH',
          body: JSON.stringify(dataInput),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || 'No se pudo actualizar el perfil.' };
        }
        if (data.user) setCurrentUser(data.user);
        if (Array.isArray(data.users)) setUsers(data.users);
        return { ok: true, message: 'Perfil actualizado correctamente.' };
      } catch {
        return { ok: false, error: 'No se pudo conectar con el servidor.' };
      }
    },
    [apiFetch, currentUser],
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<ActionResult> => {
      if (!currentUser) return { ok: false, error: 'Inicia sesión para cambiar tu contraseña.' };
      if (!isValidNewPassword(newPassword)) {
        return { ok: false, error: PASSWORD_POLICY_ERROR };
      }
      try {
        const res = await apiFetch('/api/me/password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || 'No se pudo cambiar la contraseña.' };
        }
        return {
          ok: true,
          message: 'Contraseña actualizada correctamente.',
        };
      } catch {
        return { ok: false, error: 'No se pudo conectar con el servidor.' };
      }
    },
    [apiFetch, currentUser],
  );

  const addToCart = useCallback(
    async (productId: string, quantity = 1): Promise<ActionResult> => {
      const prod = products.find((p) => p.id === productId);
      if (!prod || !prod.active) {
        return { ok: false, error: 'Producto no disponible.' };
      }
      if (prod.stock < 1) {
        return { ok: false, error: 'Producto sin stock disponible.' };
      }
      const existing = cart.find((c) => c.product.id === productId);
      const nextQty = (existing?.quantity || 0) + quantity;
      if (nextQty > prod.stock) {
        return { ok: false, error: `Solo hay ${prod.stock} unidades disponibles.` };
      }

      const nextCart = existing
        ? cart.map((c) => (c.product.id === productId ? { ...c, quantity: nextQty } : c))
        : [...cart, { product: prod, quantity: nextQty }];
      setCart(nextCart);

      if (currentUser && backendOnline) {
        try {
          const res = await apiFetch('/api/cart', {
            method: 'POST',
            body: JSON.stringify({ productId, quantity: nextQty }),
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            return { ok: false, error: errData.error || 'No se pudo guardar en el carrito.' };
          }
        } catch {
          // keep local cart
        }
      }
      return { ok: true };
    },
    [apiFetch, backendOnline, cart, currentUser, products],
  );

  const updateCartQuantity = useCallback(
    async (productId: string, quantity: number): Promise<ActionResult> => {
      const prod = products.find((p) => p.id === productId);
      if (quantity > 0 && prod && quantity > prod.stock) {
        return { ok: false, error: `Solo hay ${prod.stock} unidades disponibles.` };
      }
      const nextCart =
        quantity <= 0
          ? cart.filter((c) => c.product.id !== productId)
          : cart.map((c) => (c.product.id === productId ? { ...c, quantity } : c));
      setCart(nextCart);

      if (currentUser && backendOnline) {
        try {
          if (quantity <= 0) {
            await apiFetch(`/api/cart/${encodeURIComponent(productId)}`, { method: 'DELETE' });
          } else {
            await apiFetch('/api/cart', {
              method: 'PUT',
              body: JSON.stringify({ productId, quantity }),
            });
          }
        } catch {
          // ignore
        }
      }
      return { ok: true };
    },
    [apiFetch, backendOnline, cart, currentUser, products],
  );

  const removeFromCart = useCallback(
    async (productId: string): Promise<ActionResult> => {
      setCart((prev) => prev.filter((c) => c.product.id !== productId));
      if (currentUser && backendOnline) {
        try {
          await apiFetch(`/api/cart/${encodeURIComponent(productId)}`, { method: 'DELETE' });
        } catch {
          // ignore
        }
      }
      return { ok: true };
    },
    [apiFetch, backendOnline, currentUser],
  );

  const clearCart = useCallback(async (): Promise<ActionResult> => {
    const prevCart = [...cart];
    setCart([]);
    if (!currentUser) {
      writeGuestCart([]);
      return { ok: true };
    }
    if (backendOnline) {
      try {
        for (const item of prevCart) {
          await apiFetch(`/api/cart/${encodeURIComponent(item.product.id)}`, {
            method: 'DELETE',
          });
        }
      } catch {
        // ignore
      }
    }
    return { ok: true };
  }, [apiFetch, backendOnline, cart, currentUser]);

  const placeOrder = useCallback(
    async (input: PlaceOrderInput): Promise<ActionResult> => {
      if (input.mode === 'pay' && input.simulatedResult === 'declined') {
        return {
          ok: false,
          error: 'El pago simulado fue rechazado. No se procesó el pedido.',
        };
      }

      const today = new Date().toISOString().slice(0, 10);
      const resolvedItems = cart.map((c) => {
        const live = products.find((p) => p.id === c.product.id) || c.product;
        const resolved = resolveProductPricing(live, today);
        return {
          productId: resolved.id,
          name: resolved.name,
          quantity: c.quantity,
          price: resolved.price,
        };
      });

      const subtotal = resolvedItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
      const paymentMethod = input.mode === 'pending' ? 'unpaid' : input.method;
      const status: OrderStatus = input.mode === 'pending' ? 'pending' : 'confirmed';

      if (currentUser && backendOnline) {
        try {
          const res = await apiFetch('/api/orders', {
            method: 'POST',
            body: JSON.stringify({
              items: resolvedItems,
              shipping: input.shipping,
              paymentMethod: input.mode === 'pending' ? '' : input.method,
              simulatedResult: input.simulatedResult || 'approved',
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            return { ok: false, error: data.error || 'No se pudo registrar el pedido.' };
          }
          if (Array.isArray(data.products)) setProducts(data.products);
          if (Array.isArray(data.users)) setUsers(data.users);
          if (data.order) {
            setOrders((prev) => [data.order, ...prev]);
            setLastOrderId(data.order.id);
          }
          setCart([]);
          return { ok: true };
        } catch {
          return { ok: false, error: 'No se pudo conectar con el servidor para crear el pedido.' };
        }
      }

      const localOrder: Order = {
        id: `ORD-${Date.now().toString().slice(-6)}`,
        userId: currentUser?.id || 'guest',
        userName: input.shipping.name,
        total: subtotal,
        status,
        date: today,
        paymentMethod,
        items: resolvedItems,
        shipping: {
          name: input.shipping.name,
          email: input.shipping.email,
          phone: input.shipping.phone,
          city: input.shipping.city,
          neighborhood: input.shipping.neighborhood || '',
          address: input.shipping.address,
          notes: input.shipping.notes || '',
        },
      };

      setOrders((prev) => [localOrder, ...prev]);
      setLastOrderId(localOrder.id);
      setCart([]);
      if (!currentUser) writeGuestCart([]);
      return { ok: true };
    },
    [apiFetch, backendOnline, cart, currentUser, products],
  );

  const payPendingOrder = useCallback(
    async (
      orderId: string,
      method: PaymentMethodCode,
      simulatedResult: 'approved' | 'declined' = 'approved',
    ): Promise<ActionResult> => {
      if (simulatedResult === 'declined') {
        return { ok: false, error: 'El pago simulado fue rechazado.' };
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, status: 'confirmed', paymentMethod: method } : o,
        ),
      );
      setLastOrderId(orderId);
      setPendingPayOrderId(null);
      return { ok: true };
    },
    [],
  );

  const cancelOrder = useCallback(
    async (orderId: string): Promise<ActionResult> => {
      if (currentUser?.role === 'admin' && backendOnline) {
        try {
          const res = await apiFetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'cancelled' }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            return { ok: false, error: data.error || 'No se pudo cancelar el pedido.' };
          }
          if (Array.isArray(data.orders)) setOrders(data.orders);
          if (Array.isArray(data.users)) setUsers(data.users);
          return { ok: true };
        } catch {
          return { ok: false, error: 'Error de red al cancelar el pedido.' };
        }
      }
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, status: 'cancelled' } : o)),
      );
      return { ok: true };
    },
    [apiFetch, backendOnline, currentUser],
  );

  const startPayPendingOrder = useCallback((orderId: string) => {
    setPendingPayOrderId(orderId);
    setRoute('checkout');
    smoothScrollToY(0, 560);
  }, []);

  const addReview = useCallback(
    async (
      productId: string,
      rating: number,
      comment: string,
      media: string[] = [],
    ): Promise<ActionResult> => {
      if (!currentUser) {
        return { ok: false, error: 'Inicia sesión para publicar una reseña.' };
      }
      if (!comment.trim()) {
        return { ok: false, error: 'Escribe un comentario para tu reseña.' };
      }

      if (backendOnline) {
        try {
          const res = await apiFetch(`/api/products/${encodeURIComponent(productId)}/reviews`, {
            method: 'POST',
            body: JSON.stringify({ rating, comment: comment.trim(), media }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            return { ok: false, error: data.error || 'No se pudo guardar la reseña.' };
          }
          if (Array.isArray(data.reviews)) setReviews(data.reviews);
          if (Array.isArray(data.products)) setProducts(data.products);
          return { ok: true, message: 'Reseña publicada correctamente.' };
        } catch {
          return { ok: false, error: 'No se pudo conectar con el servidor.' };
        }
      }

      const newRev: Review = {
        id: `rev-${Date.now()}`,
        productId,
        userId: currentUser.id,
        userName: currentUser.name,
        rating,
        comment: comment.trim(),
        media,
        createdAt: new Date().toISOString().slice(0, 10),
      };
      setReviews((prev) => [newRev, ...prev]);
      return { ok: true, message: 'Reseña publicada.' };
    },
    [apiFetch, backendOnline, currentUser],
  );

  const addProduct = useCallback(
    async (dataInput: Partial<Product>): Promise<ActionResult> => {
      if (currentUser?.role !== 'admin') {
        return { ok: false, error: 'Solo administradores pueden crear productos.' };
      }
      if (backendOnline) {
        try {
          const res = await apiFetch('/api/admin/products', {
            method: 'POST',
            body: JSON.stringify(dataInput),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            return { ok: false, error: data.error || 'No se pudo crear el producto.' };
          }
          if (Array.isArray(data.products)) {
            setProducts(data.products);
          } else if (data.product) {
            setProducts((prev) => [...prev, data.product]);
          }
          return { ok: true, message: 'Producto registrado correctamente.' };
        } catch {
          return { ok: false, error: 'Error de red al crear producto.' };
        }
      }
      return { ok: false, error: 'Backend no disponible.' };
    },
    [apiFetch, backendOnline, currentUser],
  );

  const updateProduct = useCallback(
    async (productId: string, patch: Partial<Product>): Promise<ActionResult> => {
      if (currentUser?.role !== 'admin') {
        return { ok: false, error: 'Solo administradores pueden editar productos.' };
      }
      if (backendOnline) {
        try {
          const res = await apiFetch(`/api/admin/products/${encodeURIComponent(productId)}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            return { ok: false, error: data.error || 'No se pudo actualizar el producto.' };
          }
          if (Array.isArray(data.products)) {
            setProducts(
              data.products.map((p: Product) =>
                p.id === productId ? mergeProductPatch(p, patch) : p,
              ),
            );
          } else {
            setProducts((prev) =>
              prev.map((p) => (p.id === productId ? mergeProductPatch(p, patch) : p)),
            );
          }
          return { ok: true, message: 'Producto actualizado correctamente.' };
        } catch {
          return { ok: false, error: 'Error de red al actualizar producto.' };
        }
      }
      setProducts((prev) =>
        prev.map((p) => (p.id === productId ? mergeProductPatch(p, patch) : p)),
      );
      return { ok: true, message: 'Producto actualizado.' };
    },
    [apiFetch, backendOnline, currentUser],
  );

  const toggleProductActive = useCallback(
    async (productId: string): Promise<ActionResult> => {
      const target = products.find((p) => p.id === productId);
      if (!target) return { ok: false, error: 'Producto no encontrado.' };
      return updateProduct(productId, { active: !target.active });
    },
    [products, updateProduct],
  );

  const updateOrderStatus = useCallback(
    async (orderId: string, status: OrderStatus): Promise<ActionResult> => {
      if (currentUser?.role !== 'admin') {
        return { ok: false, error: 'Solo administradores pueden cambiar el estado de pedidos.' };
      }
      if (backendOnline) {
        try {
          const res = await apiFetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
            method: 'PATCH',
            body: JSON.stringify({ status }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            return { ok: false, error: data.error || 'No se pudo actualizar el pedido.' };
          }
          if (Array.isArray(data.orders)) setOrders(data.orders);
          if (Array.isArray(data.users)) setUsers(data.users);
          return { ok: true };
        } catch {
          return { ok: false, error: 'Error de red al actualizar el pedido.' };
        }
      }
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
      return { ok: true };
    },
    [apiFetch, backendOnline, currentUser],
  );

  const toggleUserActive = useCallback(
    async (userId: string): Promise<ActionResult> => {
      const target = users.find((u) => u.id === userId);
      if (!target) return { ok: false, error: 'Usuario no encontrado.' };
      const nextActive = !target.active;
      if (backendOnline) {
        try {
          const res = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
            method: 'PATCH',
            body: JSON.stringify({ active: nextActive }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            return { ok: false, error: data.error || 'No se pudo cambiar el estado del usuario.' };
          }
          if (Array.isArray(data.users)) setUsers(data.users);
          return { ok: true };
        } catch {
          return { ok: false, error: 'Error de red al actualizar usuario.' };
        }
      }
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId
            ? { ...u, active: nextActive, accountStatus: nextActive ? 'active' : 'suspended' }
            : u,
        ),
      );
      return { ok: true };
    },
    [apiFetch, backendOnline, users],
  );

  const updateUserRole = useCallback(
    async (userId: string, role: 'admin' | 'customer'): Promise<ActionResult> => {
      if (backendOnline) {
        try {
          const res = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
            method: 'PATCH',
            body: JSON.stringify({ role }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            return { ok: false, error: data.error || 'No se pudo cambiar el rol.' };
          }
          if (Array.isArray(data.users)) setUsers(data.users);
          return { ok: true };
        } catch {
          return { ok: false, error: 'Error de red al cambiar el rol.' };
        }
      }
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, role } : u)));
      return { ok: true };
    },
    [apiFetch, backendOnline],
  );

  const state: AppState = {
    route,
    selectedProductId,
    catalogCategory,
    catalogSearch,
    theme,
    currentUser,
    users,
    products,
    reviews,
    cart,
    orders,
    lastOrderId,
    pendingPayOrderId,
    loading,
    backendOnline,
  };

  const actions: AppActions = {
    navigate,
    openCatalogWith,
    toggleTheme,
    login,
    loginWithGoogle,
    register,
    verifyEmail,
    resendVerificationCode,
    requestPasswordReset,
    confirmPasswordReset,
    logout,
    updateProfile,
    changePassword,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    placeOrder,
    payPendingOrder,
    cancelOrder,
    startPayPendingOrder,
    addReview,
    addProduct,
    updateProduct,
    toggleProductActive,
    updateOrderStatus,
    toggleUserActive,
    updateUserRole,
    refreshBootstrap,
  };

  const infoMap: Record<
    Extract<
      RouteKey,
      | 'info-about'
      | 'info-contact'
      | 'info-shipping'
      | 'info-returns'
      | 'info-faq'
      | 'info-terms'
      | 'info-privacy'
    >,
    InfoPageKey
  > = {
    'info-about': 'about',
    'info-contact': 'contact',
    'info-shipping': 'shipping',
    'info-returns': 'returns',
    'info-faq': 'faq',
    'info-terms': 'terms',
    'info-privacy': 'privacy',
  };

  const renderView = () => {
    if (route in infoMap) {
      return (
        <InfoPageView
          page={infoMap[route as keyof typeof infoMap]}
          state={state}
          actions={actions}
        />
      );
    }

    switch (route) {
      case 'home':
        return <HomeView state={state} actions={actions} />;
      case 'catalog':
        return <CatalogView state={state} actions={actions} />;
      case 'product-detail':
        return <ProductDetailView state={state} actions={actions} />;
      case 'cart':
        return <CartView state={state} actions={actions} />;
      case 'checkout':
        return <CheckoutView state={state} actions={actions} />;
      case 'order-confirm':
        return <OrderConfirmView state={state} actions={actions} />;
      case 'account':
        return <AccountView state={state} actions={actions} />;
      case 'login':
        return <LoginView state={state} actions={actions} />;
      case 'admin':
        return <AdminDashboardView state={state} actions={actions} />;
      case 'admin-products':
        return <ProductsAdminView state={state} actions={actions} />;
      case 'admin-orders':
        return <OrdersAdminView state={state} actions={actions} />;
      case 'admin-users':
        return <UsersAdminView state={state} actions={actions} />;
      default:
        return <HomeView state={state} actions={actions} />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] selection:bg-[var(--brand-action)] selection:text-[#0B0D0E]">
      <Navbar state={state} actions={actions} />
      <main className="flex-1">{renderView()}</main>
      <Footer state={state} actions={actions} />
    </div>
  );
}

export default App;
