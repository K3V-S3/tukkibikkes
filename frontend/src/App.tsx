import { useCallback, useEffect, useRef, useState } from "react"
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "framer-motion"
import type {
  Product,
  ProductReview,
  CartItem,
  User,
  Order,
  OrderShipping,
  OrderStatus,
  View,
} from "./types"
import { initialProducts, initialOrders } from "./data"
import {
  GUEST_CART_STORAGE_KEY,
  reconcileCartWithAlerts,
  restoreGuestCart,
  serializeGuestCart,
} from "./utils/guestCart"
import { normalizeUser } from "./utils/normalizeUser"
import { isValidEmail, EMAIL_FORMAT_ERROR } from "./utils/emailValidation"
import { resolveProductPricing } from "./utils/promotions"
import { initSmoothWheelScroll, smoothScrollToY } from "./utils/smoothScroll"
import Navbar from "./components/Navbar"
import CatalogView from "./pages/CatalogView"
import ProductDetailView from "./pages/ProductDetailView"
import CartView from "./pages/CartView"
import CheckoutView from "./pages/CheckoutView"
import OrderConfirmView from "./pages/OrderConfirmView"
import LoginView from "./pages/LoginView"
import RegisterView from "./pages/RegisterView"
import ForgotPasswordView from "./pages/ForgotPasswordView"
import ResetPasswordView from "./pages/ResetPasswordView"
import AccountView from "./pages/AccountView"
import AdminLayout from "./pages/admin/AdminLayout"
import DashboardView from "./pages/admin/DashboardView"
import ProductsAdminView from "./pages/admin/ProductsAdminView"
import UsersAdminView from "./pages/admin/UsersAdminView"
import {
  firebaseSignOut,
  subscribeToFirebaseAuth,
  type GoogleAccountProfile,
} from "./config/firebase"

export type Theme = "dark" | "light"

export interface AppState {
  view: View
  currentUser: User | null
  cart: CartItem[]
  cartAlerts: string[]
  products: Product[]
  productReviews: ProductReview[]
  users: User[]
  orders: Order[]
  selectedProductId: string | null
  lastOrderId: string | null
  pendingPayOrderId: string | null
  flashNotice: string | null
  theme: Theme
  apiLoading: boolean
  apiError: string | null
}

export interface LoginResult {
  ok: boolean
  error?: string
  needsVerification?: boolean
  email?: string
}

export interface RegisterPayload {
  name: string
  document: string
  email: string
  password: string
  acceptedTerms: boolean
}

export interface RegisterResult {
  ok: boolean
  error?: string
  status?: number
  emailSent?: boolean
}

export interface PasswordResetRequestResult {
  ok: boolean
  emailSent?: boolean
  message?: string
  error?: string
}

export interface ActionResult {
  ok: boolean
  error?: string
  message?: string
}

export interface OrderActionResult {
  ok: boolean
  orderId?: string
  error?: string
}

export interface AppActions {
  navigate: (view: View, productId?: string, options?: { skipScrollTop?: boolean }) => void
  goBackFromProduct: () => void
  clearFlashNotice: () => void
  dismissCartAlerts: () => void
  login: (email: string, password: string, rememberMe?: boolean) => Promise<LoginResult>
  loginWithGoogle: (account: GoogleAccountProfile) => Promise<boolean>
  logout: () => void
  register: (payload: RegisterPayload) => Promise<RegisterResult>
  verifyEmail: (email: string, code: string) => Promise<ActionResult>
  resendVerification: (email: string) => Promise<RegisterResult>
  requestPasswordReset: (email: string) => Promise<PasswordResetRequestResult>
  resetPassword: (tokenOrCode: string, password: string, email?: string) => Promise<boolean>
  addToCart: (p: Product | string, q?: number) => { ok: boolean; error?: string }
  removeFromCart: (id: string) => { ok: boolean; error?: string }
  updateCartQuantity: (id: string, q: number) => { ok: boolean; error?: string }
  clearCart: () => { ok: boolean; error?: string }
  placeOrder: (params: {
    method: string
    shipping: OrderShipping
    mode?: "pay" | "pending"
    simulatedResult?: "approved" | "declined"
  }) => Promise<OrderActionResult>
  startPayPendingOrder: (orderId: string) => void
  payPendingOrder: (
    orderId: string,
    method: string,
    simulatedResult?: "approved" | "declined",
  ) => Promise<OrderActionResult>
  cancelPendingOrder: (orderId: string) => Promise<ActionResult>
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<ActionResult>
  addProduct: (p: Omit<Product, "id" | "sold" | "rating" | "reviews">) => Promise<ActionResult>
  updateProduct: (id: string, u: Partial<Product> & { strictActiveTarget?: boolean }) => Promise<ActionResult>
  addProductReview: (r: Omit<ProductReview, "id" | "createdAt">) => Promise<boolean>
  toggleProductActive: (id: string) => Promise<ActionResult>
  updateUser: (id: string, u: Partial<User>) => Promise<ActionResult>
  refreshAdminUsers: () => Promise<boolean>
  updateProfile: (name: string, email: string, document?: string) => Promise<ActionResult>
  changePassword: (currentPassword: string, newPassword: string) => Promise<boolean>
  submitContact: (name: string, email: string, message: string) => Promise<ActionResult>
  toggleTheme: () => void
}

const SESSION_TOKEN_STORAGE_KEY = "tuki-session-token"
const LEGACY_LOCAL_ACCOUNTS_KEY = "tuki-accounts-v1"
const REALTIME_CHANNEL_NAME = "tuki-realtime-sync"
const REALTIME_STORAGE_PULSE_KEY = "tuki-sync-pulse"

const readSessionToken = (): string => {
  try {
    return localStorage.getItem(SESSION_TOKEN_STORAGE_KEY) || sessionStorage.getItem(SESSION_TOKEN_STORAGE_KEY) || ""
  } catch {
    return ""
  }
}

const writeSessionToken = (token: string | null | undefined, rememberMe = true) => {
  try {
    if (token && token.trim()) {
      if (rememberMe) {
        localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token.trim())
        sessionStorage.removeItem(SESSION_TOKEN_STORAGE_KEY)
      } else {
        sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token.trim())
        localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY)
      }
    } else if (token === null) {
      localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY)
      sessionStorage.removeItem(SESSION_TOKEN_STORAGE_KEY)
    }
  } catch {
    // Ignore storage errors
  }
}

const purgeLegacyLocalAccounts = () => {
  try {
    localStorage.removeItem(LEGACY_LOCAL_ACCOUNTS_KEY)
  } catch {
    // Ignore storage errors
  }
}

const readStoredGuestCart = () => {
  try {
    return localStorage.getItem(GUEST_CART_STORAGE_KEY)
  } catch {
    return null
  }
}

const readGuestCart = (products: Product[]) =>
  restoreGuestCart(products, readStoredGuestCart())

const writeGuestCart = (cart: CartItem[]) => {
  try {
    localStorage.setItem(GUEST_CART_STORAGE_KEY, serializeGuestCart(cart))
  } catch {
    // Ignore storage errors
  }
}

const clearGuestCart = () => {
  try {
    localStorage.removeItem(GUEST_CART_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}

function readPasswordResetToken() {
  const match = window.location.hash.match(
    /^#reset-password\/([A-Za-z0-9_-]{1,128})$/,
  )
  if (!match) return null
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${window.location.search}`,
  )
  return match[1]
}

const ADMIN_ONLY_ROUTES: View[] = [
  "admin-dashboard",
  "admin-products",
  "admin-users",
]

function isAdminUser(user: User | null | undefined): boolean {
  return String(user?.role || "").trim().toLowerCase() === "admin"
}

function normalizeProductsList(rawList: unknown): Product[] {
  if (!Array.isArray(rawList) || rawList.length === 0) return []
  const today = new Date().toISOString().slice(0, 10)
  return rawList.map((item) => resolveProductPricing(item as Product, today))
}

function mergeProductPatch(base: Product, patch: Partial<Product>): Product {
  const next: Product = {
    ...base,
    ...patch,
  }
  if ("promoType" in patch) {
    next.promoType = patch.promoType ?? null
    if (patch.promoType === null) {
      next.discountPercent = undefined
      next.specialPrice = undefined
      next.promoStartDate = undefined
      next.promoEndDate = undefined
      next.originalPrice = undefined
    }
  }
  return resolveProductPricing(next)
}

const VIEW_ORDER: Record<View, number> = {
  catalog: 0,
  "product-detail": 1,
  cart: 2,
  checkout: 3,
  "order-confirm": 4,
  account: 2,
  login: 2,
  register: 3,
  "forgot-password": 3,
  "reset-password": 4,
  "admin-dashboard": 5,
  "admin-products": 6,
  "admin-users": 7,
}

const VIEW_LAYOUT_VARIANTS = {
  initial: (dir: number) => ({
    opacity: 0,
    x: dir >= 0 ? 44 : -44,
    y: 10,
  }),
  animate: {
    opacity: 1,
    x: 0,
    y: 0,
  },
  exit: (dir: number) => ({
    opacity: 0,
    x: dir >= 0 ? -32 : 32,
    y: -8,
  }),
}

export default function App() {
  const [resetToken, setResetToken] = useState<string | null>(() =>
    readPasswordResetToken(),
  )
  const [view, setView] = useState<View>(() =>
    resetToken ? "reset-password" : "catalog",
  )
  const [navDirection, setNavDirection] = useState<number>(1)
  const viewRef = useRef<View>(view)
  viewRef.current = view

  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    try {
      const stored = localStorage.getItem("tuki-current-user")
      if (stored) {
        return normalizeUser(JSON.parse(stored))
      }
    } catch {
      // Ignore storage errors
    }
    return null
  })
  const currentUserRef = useRef(currentUser)
  const [cart, setCart] = useState<CartItem[]>(() =>
    readGuestCart(initialProducts),
  )
  const cartRef = useRef(cart)
  const [cartAlerts, setCartAlerts] = useState<string[]>([])
  const [products, setProducts] = useState<Product[]>(initialProducts)
  const [productReviews, setProductReviews] = useState<ProductReview[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [orders, setOrders] = useState<Order[]>(initialOrders)
  const [selectedProductId, setSelectedProductId] = useState<string | null>(
    null,
  )
  const [lastOrderId, setLastOrderId] = useState<string | null>(null)
  const [pendingPayOrderId, setPendingPayOrderId] = useState<string | null>(null)
  const [flashNotice, setFlashNotice] = useState<string | null>(null)
  const [apiLoading, setApiLoading] = useState(true)
  const [apiError, setApiError] = useState<string | null>(null)
  const [theme, setTheme] = useState<Theme>(() =>
    localStorage.getItem("tuki-theme") === "light" ? "light" : "dark",
  )
  const history = useRef<{ view: View; productId: string | null }[]>([])
  const realtimeChannelRef = useRef<BroadcastChannel | null>(null)
  const syncInFlightRef = useRef(false)
  const mutationLockUntilRef = useRef<number>(0)

  const markRecentMutation = useCallback((ms = 4000) => {
    mutationLockUntilRef.current = Date.now() + ms
  }, [])

  const notifyRealtimeChange = useCallback((topic = "all") => {
    try {
      realtimeChannelRef.current?.postMessage({
        topic,
        ts: Date.now(),
      })
    } catch {
      // Ignore BroadcastChannel errors
    }
    try {
      localStorage.setItem(REALTIME_STORAGE_PULSE_KEY, `${topic}:${Date.now()}`)
    } catch {
      // Ignore storage errors
    }
  }, [])

  const buildAuthHeaders = useCallback(
    (extra?: Record<string, string>): Record<string, string> => {
      const headers: Record<string, string> = { ...(extra || {}) }
      const token = readSessionToken()
      if (token) {
        headers["Authorization"] = `Bearer ${token}`
        headers["X-Session-Token"] = token
      }
      return headers
    },
    [],
  )

  const setCartState = (nextCart: CartItem[]) => {
    const safeCart = Array.isArray(nextCart) ? nextCart : []
    cartRef.current = safeCart
    setCart(safeCart)
  }

  const setCurrentUserState = (
    nextUser: User | null | ((previous: User | null) => User | null),
  ) => {
    const rawUser =
      typeof nextUser === "function" ? nextUser(currentUserRef.current) : nextUser
    const resolvedUser = rawUser ? normalizeUser(rawUser) : null
    currentUserRef.current = resolvedUser
    setCurrentUser(resolvedUser)
    try {
      if (resolvedUser) {
        localStorage.setItem("tuki-current-user", JSON.stringify(resolvedUser))
      } else {
        localStorage.removeItem("tuki-current-user")
      }
    } catch {
      // Ignore storage errors
    }
  }

  const refreshAdminUsers = useCallback(async (): Promise<boolean> => {
    if (!isAdminUser(currentUserRef.current)) return false
    try {
      purgeLegacyLocalAccounts()
      const response = await fetch("/api/admin/users", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: buildAuthHeaders({ Accept: "application/json" }),
      })
      if (!response.ok) return false
      const data = await response.json().catch(() => null)
      if (data && Array.isArray(data.users)) {
        const normalizedList = data.users.map((u: unknown) => normalizeUser(u))
        setUsers(normalizedList)
        return true
      }
      return false
    } catch {
      return false
    }
  }, [buildAuthHeaders])

  const syncRealtimeState = useCallback(async () => {
    if (syncInFlightRef.current) return
    if (Date.now() < mutationLockUntilRef.current) return
    syncInFlightRef.current = true
    try {
      purgeLegacyLocalAccounts()

      const bootstrapRes = await fetch("/api/bootstrap", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: buildAuthHeaders({ Accept: "application/json" }),
      }).catch(() => null)

      if (bootstrapRes && bootstrapRes.ok) {
        const data = await bootstrapRes.json().catch(() => null)
        if (data && Date.now() >= mutationLockUntilRef.current) {
          const nextProducts = normalizeProductsList(data.products)
          if (nextProducts.length > 0) {
            setProducts(nextProducts)
            if (cartRef.current.length > 0) {
              const { cart: reconciled, alerts } = reconcileCartWithAlerts(
                nextProducts,
                cartRef.current,
                [],
              )
              if (alerts.length > 0) {
                setCartAlerts((prev) => Array.from(new Set([...prev, ...alerts])))
              }
              if (JSON.stringify(reconciled) !== JSON.stringify(cartRef.current)) {
                setCartState(reconciled)
                writeGuestCart(reconciled)
              }
            }
          }
          if (Array.isArray(data.reviews)) {
            setProductReviews(data.reviews)
          }
          if (Array.isArray(data.orders)) {
            setOrders(data.orders)
          }
          if (Array.isArray(data.users) && data.users.length > 0) {
            setUsers(data.users.map((u: unknown) => normalizeUser(u)))
          }
          if (data.currentUser) {
            const user = normalizeUser(data.currentUser)
            setCurrentUserState(user)
            if (viewRef.current.startsWith("admin-") && !isAdminUser(user)) {
              setView("catalog")
            }
          } else if (currentUserRef.current) {
            writeSessionToken(null)
            setCurrentUserState(null)
            if (viewRef.current.startsWith("admin-") || viewRef.current === "account") {
              setView("catalog")
            }
          }
        }
      }
    } finally {
      syncInFlightRef.current = false
    }
  }, [buildAuthHeaders])

  const refresh = useCallback(async () => {
    setApiLoading(true)
    try {
      purgeLegacyLocalAccounts()
      const bootstrapRes = await fetch("/api/bootstrap", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: buildAuthHeaders({ Accept: "application/json" }),
      }).catch(() => null)

      if (bootstrapRes && bootstrapRes.ok) {
        const data = await bootstrapRes.json().catch(() => null)
        if (data) {
          const parsedProducts = normalizeProductsList(data.products)
          const nextProducts =
            parsedProducts.length > 0 ? parsedProducts : initialProducts
          setProducts(nextProducts)
          if (Array.isArray(data.users) && data.users.length > 0) {
            setUsers(data.users.map((u: unknown) => normalizeUser(u)))
          }
          const guestCart = restoreGuestCart(nextProducts, readStoredGuestCart())
          if (data.currentUser) {
            const user = normalizeUser(data.currentUser)
            setCurrentUserState(user)
            const { cart: merged, alerts } = reconcileCartWithAlerts(
              nextProducts,
              Array.isArray(data.cart) ? data.cart : [],
              guestCart,
            )
            setCartState(merged)
            if (alerts.length > 0) setCartAlerts(alerts)
            clearGuestCart()
            if (isAdminUser(user)) {
              await refreshAdminUsers()
            }
          } else {
            setCurrentUserState(null)
            setCartState(guestCart)
            writeGuestCart(guestCart)
          }
          if (Array.isArray(data.reviews)) setProductReviews(data.reviews)
          if (Array.isArray(data.orders)) setOrders(data.orders)
        }
      } else {
        setProducts(initialProducts)
        const guestCart = restoreGuestCart(initialProducts, readStoredGuestCart())
        setCartState(guestCart)
        writeGuestCart(guestCart)
      }
    } finally {
      setApiLoading(false)
    }
  }, [buildAuthHeaders, refreshAdminUsers])

  useEffect(() => {
    const cleanupWheel = initSmoothWheelScroll()
    void refresh()
    const unsubscribe = subscribeToFirebaseAuth((fbUser) => {
      if (fbUser && fbUser.email && !currentUserRef.current) {
        const cleanEmail = fbUser.email.trim().toLowerCase()
        const cleanName =
          fbUser.displayName?.trim() ||
          cleanEmail.split("@")[0] ||
          "Usuario Google"
        void fetch("/api/auth/google", {
          method: "POST",
          credentials: "same-origin",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            uid: fbUser.uid,
            name: cleanName,
            email: cleanEmail,
          }),
        })
          .then(async (res) => {
            if (!res.ok) return
            const data = await res.json().catch(() => null)
            if (data?.sessionToken) {
              writeSessionToken(data.sessionToken, true)
            }
            if (data?.user) {
              const user = normalizeUser(data.user)
              setCurrentUserState(user)
              await refresh()
              notifyRealtimeChange("auth")
            }
          })
          .catch(() => null)
      }
    })
    return () => {
      cleanupWheel()
      unsubscribe()
    }
  }, [buildAuthHeaders, notifyRealtimeChange, refresh])

  useEffect(() => {
    let channel: BroadcastChannel | null = null
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(REALTIME_CHANNEL_NAME)
        realtimeChannelRef.current = channel
        channel.onmessage = () => {
          void syncRealtimeState()
        }
      }
    } catch {
      // BroadcastChannel not supported
    }

    const onStorage = (event: StorageEvent) => {
      if (
        event.key === REALTIME_STORAGE_PULSE_KEY ||
        event.key === SESSION_TOKEN_STORAGE_KEY ||
        event.key === "tuki-current-user"
      ) {
        void syncRealtimeState()
      }
    }

    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void syncRealtimeState()
      }
    }

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() >= mutationLockUntilRef.current) {
        void syncRealtimeState()
      }
    }, 15000)

    window.addEventListener("storage", onStorage)
    window.addEventListener("focus", onFocusOrVisible)
    document.addEventListener("visibilitychange", onFocusOrVisible)

    return () => {
      window.clearInterval(interval)
      window.removeEventListener("storage", onStorage)
      window.removeEventListener("focus", onFocusOrVisible)
      document.removeEventListener("visibilitychange", onFocusOrVisible)
      try {
        channel?.close()
      } catch {
        // Ignore
      }
      realtimeChannelRef.current = null
    }
  }, [syncRealtimeState])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem("tuki-theme", theme)
  }, [theme])

  useEffect(() => {
    if (!apiLoading && ADMIN_ONLY_ROUTES.includes(view) && !isAdminUser(currentUser)) {
      setView(currentUser ? "catalog" : "login")
    }
  }, [apiLoading, view, currentUser])

  const transitionToView = (nextView: View) => {
    const currentRank = VIEW_ORDER[viewRef.current] ?? 0
    const nextRank = VIEW_ORDER[nextView] ?? 0
    setNavDirection(nextRank >= currentRank ? 1 : -1)
    setView(nextView)
  }

  const navigate = (
    nextView: View,
    productId?: string,
    options?: { skipScrollTop?: boolean },
  ) => {
    const latestUser = currentUserRef.current
    if (nextView === "checkout" && !latestUser) {
      localStorage.setItem("tuki-auth-return", "checkout")
      transitionToView("login")
      smoothScrollToY(0, 520)
      return
    }
    if (
      (ADMIN_ONLY_ROUTES.includes(nextView) || nextView.startsWith("admin-")) &&
      !isAdminUser(latestUser)
    ) {
      transitionToView(latestUser ? "catalog" : "login")
      return
    }
    if (nextView === "account" && !latestUser) {
      transitionToView("login")
      return
    }
    if (nextView !== "checkout") {
      setPendingPayOrderId(null)
    }
    if (nextView === "admin-users") {
      void refreshAdminUsers()
    }
    if (nextView === "product-detail" && productId) {
      history.current.push({ view, productId: selectedProductId })
      setSelectedProductId(productId)
    }
    transitionToView(nextView)
    if (!options?.skipScrollTop) {
      smoothScrollToY(0, 520)
    }
  }

  const goBackFromProduct = () => {
    const previous = history.current.pop()
    setNavDirection(-1)
    setView(previous?.view || "catalog")
    setSelectedProductId(previous?.productId || null)
    smoothScrollToY(0, 520)
  }

  const login = async (
    email: string,
    password: string,
    rememberMe = true,
  ): Promise<LoginResult> => {
    const cleanEmail = email.trim().toLowerCase()
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ email: cleanEmail, password, rememberMe }),
      })
      const data = await response.json().catch(() => null)
      if (response.ok && data?.user) {
        if (data.sessionToken) {
          writeSessionToken(data.sessionToken, rememberMe)
        }
        const user = normalizeUser(data.user)
        setCurrentUserState(user)
        setApiError(null)
        setFlashNotice(null)
        await refresh()
        notifyRealtimeChange("auth")
        return { ok: true }
      }
      return {
        ok: false,
        error: data?.error || "Correo o contraseña incorrectos",
        needsVerification: data?.needsVerification === true,
        email: typeof data?.email === "string" ? data.email : cleanEmail,
      }
    } catch {
      return {
        ok: false,
        error: "No se pudo conectar con el servidor. Verifica tu conexión.",
      }
    }
  }

  const register = async (payload: RegisterPayload): Promise<RegisterResult> => {
    const cleanName = payload.name.trim()
    const cleanEmail = payload.email.trim().toLowerCase()
    const cleanDoc = payload.document.replace(/\D/g, "")
    if (!isValidEmail(cleanEmail)) {
      return { ok: false, error: EMAIL_FORMAT_ERROR, status: 400 }
    }
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          name: cleanName,
          document: cleanDoc,
          email: cleanEmail,
          password: payload.password,
          acceptedTerms: payload.acceptedTerms,
        }),
      })
      const data = await response.json().catch(() => null)
      if (response.ok && data?.emailSent === true) {
        setApiError(null)
        return {
          ok: true,
          emailSent: true,
        }
      }
      return {
        ok: false,
        error:
          data?.error ||
          "No pudimos enviar el código de verificación a tu correo. Inténtalo de nuevo.",
        status: response.status,
      }
    } catch {
      return {
        ok: false,
        error: "No se pudo conectar con el servidor.",
        status: 503,
      }
    }
  }

  const verifyEmail = async (email: string, code: string): Promise<ActionResult> => {
    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), code: code.trim() }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok) {
        setFlashNotice("Cuenta verificada correctamente. Ya puedes iniciar sesión.")
        return { ok: true, message: data?.message }
      }
      return { ok: false, error: data?.error || "Código inválido o expirado." }
    } catch {
      return { ok: false, error: "Error de conexión al verificar el correo." }
    }
  }

  const resendVerification = async (email: string): Promise<RegisterResult> => {
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.emailSent === true) {
        return {
          ok: true,
          emailSent: true,
        }
      }
      return {
        ok: false,
        error:
          data?.error ||
          "No pudimos reenviar el código de verificación a tu correo.",
      }
    } catch {
      return { ok: false, error: "Error de conexión al reenviar el código." }
    }
  }

  const requestPasswordReset = async (
    email: string,
  ): Promise<PasswordResetRequestResult> => {
    const cleanEmail = email.trim().toLowerCase()
    try {
      const response = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ email: cleanEmail }),
      })
      const data = await response.json().catch(() => ({}))
      if (response.ok && data?.ok) {
        return {
          ok: true,
          emailSent: data.emailSent === true,
          message: data.message,
        }
      }
      return {
        ok: false,
        error: data?.error || "No pudimos procesar la solicitud.",
      }
    } catch {
      return {
        ok: false,
        error: "No pudimos conectar con el servidor. Inténtalo de nuevo.",
      }
    }
  }

  const resetPassword = async (
    tokenOrCode: string,
    password: string,
    email?: string,
  ) => {
    const cleanEmail = email?.trim().toLowerCase() || ""
    try {
      const response = await fetch("/api/auth/password-reset/confirm", {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          email: cleanEmail,
          code: tokenOrCode.trim(),
          token: tokenOrCode.trim(),
          password,
        }),
      })
      if (response.ok) {
        setResetToken(null)
        writeSessionToken(null)
        setCurrentUserState(null)
        return true
      }
      return false
    } catch {
      return false
    }
  }

  const logout = () => {
    void firebaseSignOut()
    void fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: buildAuthHeaders(),
    }).catch(() => null)
    writeSessionToken(null)
    setCurrentUserState(null)
    setPendingPayOrderId(null)
    transitionToView("catalog")
    notifyRealtimeChange("auth")
  }

  const addToCart = (
    productOrId: Product | string,
    quantity = 1,
  ): { ok: boolean; error?: string } => {
    const productId = typeof productOrId === "string" ? productOrId : productOrId?.id
    const product =
      products.find((item) => item.id === productId) ||
      (typeof productOrId === "object" && productOrId ? productOrId : undefined)
    if (!product || !product.active || product.stock <= 0) {
      return { ok: false, error: "Este producto no está disponible" }
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      return { ok: false, error: "Ingresa una cantidad válida" }
    }
    const existing = cartRef.current.find((item) => item.product.id === product.id)
    const desired = (existing?.quantity || 0) + quantity
    if (desired > product.stock) {
      return { ok: false, error: `Solo hay ${product.stock} unidades disponibles` }
    }
    const nextQuantity = Math.min(product.stock, 20, desired)
    const resolvedProduct = resolveProductPricing(product)
    const nextCart = existing
      ? cartRef.current.map((item) =>
          item.product.id === product.id
            ? {
                ...item,
                product: resolvedProduct,
                quantity: nextQuantity,
                savedUnitPrice: resolvedProduct.price,
              }
            : item,
        )
      : [
          ...cartRef.current,
          {
            product: resolvedProduct,
            quantity: nextQuantity,
            savedUnitPrice: resolvedProduct.price,
          },
        ]
    setCartState(nextCart)
    writeGuestCart(nextCart)
    if (currentUserRef.current) {
      void fetch("/api/cart", {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ productId: product.id, quantity: nextQuantity }),
      }).catch(() => null)
    }
    return { ok: true }
  }

  const removeFromCart = (productId: string): { ok: boolean; error?: string } => {
    const nextCart = cartRef.current.filter((item) => item.product.id !== productId)
    setCartState(nextCart)
    writeGuestCart(nextCart)
    if (currentUserRef.current) {
      void fetch(`/api/cart/${encodeURIComponent(productId)}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: buildAuthHeaders(),
      }).catch(() => null)
    }
    return { ok: true }
  }

  const updateCartQuantity = (
    productId: string,
    quantity: number,
  ): { ok: boolean; error?: string } => {
    if (quantity < 1) {
      return removeFromCart(productId)
    }
    const existing = cartRef.current.find((item) => item.product.id === productId)
    if (!existing) return { ok: false, error: "Producto no encontrado en el carrito" }
    const liveProduct = products.find((item) => item.id === productId) || existing.product
    const requested = Math.trunc(quantity)
    if (requested > liveProduct.stock) {
      return { ok: false, error: `Solo hay ${liveProduct.stock} unidades disponibles` }
    }
    const nextQuantity = Math.min(liveProduct.stock, 20, requested)
    const resolvedProduct = resolveProductPricing(liveProduct)
    const nextCart = cartRef.current.map((item) =>
      item.product.id === productId
        ? {
            ...item,
            product: resolvedProduct,
            quantity: nextQuantity,
            savedUnitPrice: resolvedProduct.price,
          }
        : item,
    )
    setCartState(nextCart)
    writeGuestCart(nextCart)
    if (currentUserRef.current) {
      void fetch("/api/cart", {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ productId, quantity: nextQuantity }),
      }).catch(() => null)
    }
    return { ok: true }
  }

  const clearCart = (): { ok: boolean; error?: string } => {
    const previousCart = [...cartRef.current]
    setCartState([])
    clearGuestCart()
    if (currentUserRef.current) {
      for (const item of previousCart) {
        void fetch(`/api/cart/${encodeURIComponent(item.product.id)}`, {
          method: "DELETE",
          credentials: "same-origin",
          headers: buildAuthHeaders(),
        }).catch(() => null)
      }
    }
    return { ok: true }
  }

  const placeOrder = async ({
    method,
    shipping,
    mode = "pay",
    simulatedResult = "approved",
  }: {
    method: string
    shipping: OrderShipping
    mode?: "pay" | "pending"
    simulatedResult?: "approved" | "declined"
  }): Promise<OrderActionResult> => {
    if (mode === "pay" && simulatedResult === "declined") {
      return {
        ok: false,
        error: "Pago rechazado. Verifica los datos del método de pago e inténtalo nuevamente.",
      }
    }
    const currentCart = cartRef.current
    if (!currentCart.length) return { ok: false, error: "Tu carrito está vacío" }

    const today = new Date().toISOString().slice(0, 10)
    const orderItemsPayload = currentCart.map((item) => {
      const liveProduct = products.find((p) => p.id === item.product.id) || item.product
      const resolved = resolveProductPricing(liveProduct, today)
      return {
        productId: resolved.id,
        name: resolved.name,
        quantity: item.quantity,
        price: resolved.price,
      }
    })

    try {
      markRecentMutation(5000)
      const res = await fetch("/api/orders", {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          paymentMethod: method,
          shipping,
          mode,
          simulatedResult,
          items: orderItemsPayload,
        }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.order) {
        const createdOrder: Order = data.order
        setOrders((prev) => [
          createdOrder,
          ...prev.filter((o) => o.id !== createdOrder.id),
        ])
        const parsedProducts = normalizeProductsList(data.products)
        if (parsedProducts.length > 0) {
          setProducts(parsedProducts)
        }
        if (Array.isArray(data.users) && data.users.length > 0) {
          setUsers(data.users.map((u: unknown) => normalizeUser(u)))
        }
        setCartState([])
        clearGuestCart()
        setPendingPayOrderId(null)
        setLastOrderId(createdOrder.id)
        setApiError(null)
        notifyRealtimeChange("orders")
        return { ok: true, orderId: createdOrder.id }
      }
      return {
        ok: false,
        error: data?.error || "No pudimos registrar el pedido. Verifica tus datos.",
      }
    } catch {
      return { ok: false, error: "Error de conexión al procesar el pedido." }
    }
  }

  const startPayPendingOrder = (orderId: string) => {
    setPendingPayOrderId(orderId)
    transitionToView("checkout")
    smoothScrollToY(0, 520)
  }

  const payPendingOrder = async (
    orderId: string,
    method: string,
    simulatedResult: "approved" | "declined" = "approved",
  ): Promise<OrderActionResult> => {
    try {
      markRecentMutation(5000)
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/pay`, {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ paymentMethod: method, simulatedResult }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.order) {
        if (Array.isArray(data.orders)) setOrders(data.orders)
        const parsedProducts = normalizeProductsList(data.products)
        if (parsedProducts.length > 0) setProducts(parsedProducts)
        setPendingPayOrderId(null)
        setLastOrderId(data.order.id)
        notifyRealtimeChange("orders")
        return { ok: true, orderId: data.order.id }
      }
      return { ok: false, error: data?.error || "El pago fue rechazado." }
    } catch {
      return { ok: false, error: "Error de conexión al procesar el pago." }
    }
  }

  const cancelPendingOrder = async (orderId: string): Promise<ActionResult> => {
    try {
      markRecentMutation(5000)
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok) {
        if (Array.isArray(data?.orders)) setOrders(data.orders)
        const parsedProducts = normalizeProductsList(data?.products)
        if (parsedProducts.length > 0) setProducts(parsedProducts)
        notifyRealtimeChange("orders")
        return { ok: true, message: "Pedido cancelado correctamente." }
      }
      return { ok: false, error: data?.error || "No se pudo cancelar el pedido." }
    } catch {
      return { ok: false, error: "Error de conexión al cancelar el pedido." }
    }
  }

  const updateOrderStatus = async (
    orderId: string,
    status: OrderStatus,
  ): Promise<ActionResult> => {
    try {
      markRecentMutation(5000)
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ status }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data) {
        if (Array.isArray(data.orders)) setOrders(data.orders)
        const parsedProducts = normalizeProductsList(data.products)
        if (parsedProducts.length > 0) setProducts(parsedProducts)
        if (Array.isArray(data.users)) {
          setUsers(data.users.map((u: unknown) => normalizeUser(u)))
        }
        notifyRealtimeChange("orders")
        return { ok: true }
      }
      return { ok: false, error: data?.error || "No se pudo actualizar el estado del pedido." }
    } catch {
      return { ok: false, error: "Error de conexión al actualizar el pedido." }
    }
  }

  const addProduct = async (
    product: Omit<Product, "id" | "sold" | "rating" | "reviews">,
  ): Promise<ActionResult> => {
    try {
      markRecentMutation(5000)
      const res = await fetch("/api/admin/products", {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(product),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data) {
        const parsedProducts = normalizeProductsList(data.products)
        if (parsedProducts.length > 0) setProducts(parsedProducts)
        notifyRealtimeChange("products")
        return { ok: true, message: "Producto registrado correctamente." }
      }
      return { ok: false, error: data?.error || "No se pudo crear el producto." }
    } catch {
      return { ok: false, error: "Error de conexión al crear el producto." }
    }
  }

  const updateProduct = async (
    id: string,
    updates: Partial<Product> & { strictActiveTarget?: boolean },
  ): Promise<ActionResult> => {
    try {
      markRecentMutation(5000)
      const res = await fetch(`/api/admin/products/${encodeURIComponent(id)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(updates),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data) {
        const parsedProducts = normalizeProductsList(data.products)
        if (parsedProducts.length > 0) {
          setProducts(
            parsedProducts.map((p: Product) =>
              p.id === id ? mergeProductPatch(p, updates) : p,
            ),
          )
        } else {
          setProducts((prev) =>
            prev.map((p) => (p.id === id ? mergeProductPatch(p, updates) : p)),
          )
        }
        notifyRealtimeChange("products")
        return { ok: true, message: "Producto actualizado correctamente." }
      }
      return { ok: false, error: data?.error || "No se pudo actualizar el producto." }
    } catch {
      return { ok: false, error: "Error de conexión al actualizar el producto." }
    }
  }

  const toggleProductActive = async (id: string): Promise<ActionResult> => {
    const target = products.find((p) => p.id === id)
    if (!target) return { ok: false, error: "Producto no encontrado." }
    const nextActive = !target.active
    return updateProduct(id, { active: nextActive, strictActiveTarget: nextActive })
  }

  const updateUser = async (
    id: string,
    updates: Partial<User>,
  ): Promise<ActionResult> => {
    try {
      markRecentMutation(5000)
      const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(updates),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        return { ok: false, error: data?.error || "No se pudo actualizar el usuario." }
      }
      if (Array.isArray(data?.users)) {
        setUsers(data.users.map((u: unknown) => normalizeUser(u)))
      } else {
        await refreshAdminUsers()
      }
      notifyRealtimeChange("users")
      return { ok: true, message: "Usuario actualizado correctamente." }
    } catch {
      return { ok: false, error: "Error de conexión al actualizar el usuario." }
    }
  }

  const addProductReview = async (
    review: Omit<ProductReview, "id" | "createdAt">,
  ) => {
    try {
      markRecentMutation(5000)
      const res = await fetch(
        `/api/products/${encodeURIComponent(review.productId)}/reviews`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            productId: review.productId,
            rating: review.rating,
            comment: review.comment,
          }),
        },
      )
      const data = await res.json().catch(() => null)
      if (res.ok && data) {
        if (Array.isArray(data.reviews)) setProductReviews(data.reviews)
        const parsedProducts = normalizeProductsList(data.products)
        if (parsedProducts.length > 0) setProducts(parsedProducts)
        notifyRealtimeChange("reviews")
        return true
      }
      return false
    } catch {
      return false
    }
  }

  const updateProfile = async (
    name: string,
    email: string,
    document?: string,
  ): Promise<ActionResult> => {
    const cleanName = name.trim()
    const cleanEmail = email.trim().toLowerCase()
    if (!cleanName || !isValidEmail(cleanEmail)) {
      return { ok: false, error: EMAIL_FORMAT_ERROR }
    }
    try {
      markRecentMutation(5000)
      const res = await fetch("/api/profile", {
        method: "PATCH",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          ...(document !== undefined ? { document } : {}),
        }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.user) {
        if (data.sessionToken) writeSessionToken(data.sessionToken, true)
        if (Array.isArray(data.users) && data.users.length > 0) {
          setUsers(data.users.map((u: unknown) => normalizeUser(u)))
        }
        const updated = normalizeUser(data.user)
        setCurrentUserState(updated)
        notifyRealtimeChange("profile")
        return { ok: true, message: "Tu información fue actualizada." }
      }
      return { ok: false, error: data?.error || "No pudimos actualizar tu perfil." }
    } catch {
      return { ok: false, error: "Error de conexión al actualizar tu perfil." }
    }
  }

  const changePassword = async (
    currentPassword: string,
    newPassword: string,
  ) => {
    try {
      const res = await fetch("/api/profile/password", {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok) {
        if (data?.sessionToken) writeSessionToken(data.sessionToken, true)
        return true
      }
      return false
    } catch {
      return false
    }
  }

  const submitContact = async (
    name: string,
    email: string,
    message: string,
  ): Promise<ActionResult> => {
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, message }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok) {
        return { ok: true, message: data?.message || "Mensaje enviado correctamente" }
      }
      return { ok: false, error: data?.error || "No se pudo enviar el mensaje." }
    } catch {
      return { ok: false, error: "No pudimos conectar con el servidor. Tu mensaje se conservó." }
    }
  }

  const loginWithGoogle = async (account: GoogleAccountProfile) => {
    const cleanEmail = account.email.trim().toLowerCase()
    const cleanName =
      account.name.trim() || cleanEmail.split("@")[0] || "Usuario Google"
    try {
      const response = await fetch("/api/auth/google", {
        method: "POST",
        credentials: "same-origin",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          uid: account.uid,
          name: cleanName,
          email: cleanEmail,
          idToken: account.idToken,
        }),
      })
      const data = await response.json().catch(() => null)
      if (response.ok && data?.user) {
        if (data.sessionToken) writeSessionToken(data.sessionToken, true)
        const user = normalizeUser(data.user)
        setCurrentUserState(user)
        setApiError(null)
        await refresh()
        notifyRealtimeChange("users")
        return true
      }
      setApiError(data?.error || "No se pudo autenticar la cuenta de Google.")
      return false
    } catch {
      setApiError("No se pudo conectar con el servidor para iniciar sesión con Google.")
      return false
    }
  }

  const state: AppState = {
    view,
    currentUser,
    cart,
    cartAlerts,
    products,
    productReviews,
    users,
    orders,
    selectedProductId,
    lastOrderId,
    pendingPayOrderId,
    flashNotice,
    theme,
    apiLoading,
    apiError,
  }
  const actions: AppActions = {
    navigate,
    goBackFromProduct,
    clearFlashNotice: () => setFlashNotice(null),
    dismissCartAlerts: () => setCartAlerts([]),
    login,
    loginWithGoogle,
    logout,
    register,
    verifyEmail,
    resendVerification,
    requestPasswordReset,
    resetPassword,
    addToCart,
    removeFromCart,
    updateCartQuantity,
    clearCart,
    placeOrder,
    startPayPendingOrder,
    payPendingOrder,
    cancelPendingOrder,
    updateOrderStatus,
    addProduct,
    updateProduct,
    addProductReview,
    toggleProductActive,
    updateUser,
    refreshAdminUsers,
    updateProfile,
    changePassword,
    submitContact,
    toggleTheme: () =>
      setTheme((previous) => (previous === "dark" ? "light" : "dark")),
  }
  const [showScrollTop, setShowScrollTop] = useState(false)

  useEffect(() => {
    let rafId = 0
    const onScroll = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(() => {
        rafId = 0
        setShowScrollTop((window.scrollY || 0) > 360)
      })
    }
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener("scroll", onScroll)
    }
  }, [view])

  const admin = view.startsWith("admin-")

  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id="tuki-store">
        <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-x-clip">
          {state.apiError && (
            <div
              className="fixed top-0 inset-x-0 z-50 bg-red-950 text-red-100 text-sm px-4 py-2 text-center"
              role="alert"
            >
              {state.apiError}
              <button className="ml-3 underline" onClick={() => setApiError(null)}>
                Cerrar
              </button>
            </div>
          )}
          {!admin && <Navbar state={state} actions={actions} />}
          {admin ? (
            <AdminLayout state={state} actions={actions}>
              {view === "admin-dashboard" && (
                <DashboardView state={state} actions={actions} />
              )}
              {view === "admin-products" && (
                <ProductsAdminView state={state} actions={actions} />
              )}
              {view === "admin-users" && (
                <UsersAdminView state={state} actions={actions} />
              )}
            </AdminLayout>
          ) : (
            <AnimatePresence mode="wait" custom={navDirection}>
              <motion.main
                key={view}
                custom={navDirection}
                layout="position"
                variants={VIEW_LAYOUT_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                transition={{
                  layout: { duration: 0.38, ease: [0.16, 1, 0.3, 1] },
                  x: { type: "spring", stiffness: 270, damping: 28, mass: 0.85 },
                  y: { type: "spring", stiffness: 270, damping: 28, mass: 0.85 },
                  opacity: { duration: 0.22, ease: "easeOut" },
                }}
              >
                {view === "catalog" && (
                  <CatalogView state={state} actions={actions} />
                )}
                {view === "product-detail" && (
                  <ProductDetailView
                    state={state}
                    actions={actions}
                    product={
                      products.find((p) => p.id === selectedProductId) ?? null
                    }
                  />
                )}
                {view === "cart" && <CartView state={state} actions={actions} />}
                {view === "checkout" && (
                  <CheckoutView state={state} actions={actions} />
                )}
                {view === "order-confirm" && (
                  <OrderConfirmView state={state} actions={actions} />
                )}
                {view === "login" && <LoginView state={state} actions={actions} />}
                {view === "register" && (
                  <RegisterView state={state} actions={actions} />
                )}
                {view === "forgot-password" && (
                  <ForgotPasswordView state={state} actions={actions} />
                )}
                {view === "reset-password" && (
                  <ResetPasswordView
                    token={resetToken ?? ""}
                    state={state}
                    actions={actions}
                  />
                )}
                {view === "account" && (
                  <AccountView state={state} actions={actions} />
                )}
              </motion.main>
            </AnimatePresence>
          )}
          <AnimatePresence>
            {!admin && showScrollTop && (
              <motion.button
                type="button"
                initial={{ opacity: 0, y: 18, scale: 0.86 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 16, scale: 0.86 }}
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.92 }}
                transition={{ type: "spring", stiffness: 360, damping: 26 }}
                onClick={() => smoothScrollToY(0, 880)}
                aria-label="Volver arriba"
                title="Volver arriba"
                className="fixed bottom-5 right-5 z-40 w-11 h-11 rounded-full bg-[var(--brand-action)] hover:bg-[var(--brand-hover)] text-[#0B0D0E] shadow-xl shadow-black/35 flex items-center justify-center cursor-pointer"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.4" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
                </svg>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </LayoutGroup>
    </MotionConfig>
  )
}
