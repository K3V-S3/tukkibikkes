import { isValidNewPassword, PASSWORD_POLICY_ERROR } from '../../frontend/src/utils/passwordPolicy';
import { isValidEmail } from '../../frontend/src/utils/emailValidation';
import {
  confirmPasswordReset,
  ensureEmailVerificationSchema,
  registerWithEmailVerification,
  requestPasswordReset,
  resendEmailVerificationCode,
  verifyEmailCode,
} from './services/passwordReset.service';
import {
  privateGeminiGroundingRoute,
  privateGeminiDemoStatus,
} from './services/privateGeminiGrounding.service';

interface D1Stmt {
  bind(...args: unknown[]): D1Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

interface DB {
  prepare(sql: string): D1Stmt;
  batch(statements: D1Stmt[]): Promise<unknown>;
}

interface Assets {
  fetch(request: Request): Promise<Response>;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

interface Env {
  DB: DB;
  ASSETS: Assets;
  TUKI_DEPLOYMENT_STAGE?: string;
  GEMINI_DEMO_ENABLED?: string;
  GEMINI_DEMO_AUDIENCE?: string;
  GEMINI_DEMO_ADULT_OWNER_CONFIRMED?: string;
  GEMINI_DEMO_FREE_ONLY_CONFIRMED?: string;
  GEMINI_DEMO_OWNER_ID?: string;
  GEMINI_DEMO_API_KEY?: string;
  GEMINI_DEMO_DAILY_COST_CAP_USD?: string;
  APP_PUBLIC_URL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
  WOMPI_ENV?: 'sandbox';
  WOMPI_PUBLIC_KEY?: string;
  WOMPI_INTEGRITY_SECRET?: string;
  WOMPI_EVENTS_SECRET?: string;
  WOMPI_API_URL?: string;
}

interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success?: boolean;
  meta?: Record<string, unknown>;
}

interface ProductRow {
  id: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  original_price: number | null;
  normal_price: number | null;
  promo_type: string | null;
  discount_percent: number | null;
  special_price: number | null;
  promo_start_date: string | null;
  promo_end_date: string | null;
  description: string;
  specs_json: string;
  image_url: string;
  additional_images_json: string;
  stock: number;
  active: number;
  sold: number;
  rating: number;
  reviews_count: number;
  updated_at: string;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  document?: string;
  role: string;
  active: number | boolean;
  account_status?: string;
  accountStatus?: string;
  created_at?: string;
  createdAt?: string;
  orders?: number;
  totalSpent?: number;
}

const MAX_BODY = 5 * 1024 * 1024;
const DEFAULT_PRODUCT_IMAGE =
  'https://images.unsplash.com/photo-1558618666-fcd25c85cd64?w=600&h=400&fit=crop&auto=format';
const MAX_DATA_IMAGE_CHARS = 4_200_000;
const jsonHeaders = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};
const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`;
const enc = new TextEncoder();

function response(body: unknown, status = 200, extra: HeadersInit = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...jsonHeaders, ...extra },
  });
}

function fail(message: string, status = 400) {
  return response({ error: message }, status);
}

function cookie(name: string, value: string, maxAge: number) {
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

async function digest(value: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(value)))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
}

function randomB64(bytes = 32) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

const NEW_PASSWORD_ITERATIONS = 100_000;
const MAX_PASSWORD_VERIFY_ITERATIONS = 100_000;

async function passwordHash(
  password: string,
  salt?: Uint8Array,
  iterations = NEW_PASSWORD_ITERATIONS,
) {
  const safeIterations = Math.min(iterations, 100_000);
  const s = salt || crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: s as BufferSource, iterations: safeIterations, hash: 'SHA-256' },
    key,
    256,
  );
  return {
    hash: randomHex(new Uint8Array(bits)),
    salt: btoa(String.fromCharCode(...s)),
    iterations: safeIterations,
  };
}

function randomHex(a: Uint8Array) {
  return [...a].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function verifyPassword(
  password: string,
  row: { password_hash: string; password_salt: string; password_iterations: number },
) {
  if (!Number.isSafeInteger(row.password_iterations) || row.password_iterations < 1) {
    return false;
  }
  const safeIterations = Math.min(row.password_iterations, MAX_PASSWORD_VERIFY_ITERATIONS);
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: Uint8Array.from(atob(row.password_salt), (c) => c.charCodeAt(0)),
      iterations: safeIterations,
      hash: 'SHA-256',
    },
    key,
    256,
  );
  return randomHex(new Uint8Array(bits)) === row.password_hash;
}

function validEmail(v: unknown): v is string {
  return typeof v === 'string' && isValidEmail(v);
}

function text(v: unknown, max: number) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function sanitizeProductImage(rawInput: unknown, fallback: string): string {
  if (typeof rawInput !== 'string') return fallback;
  const trimmed = rawInput.trim();
  if (!trimmed) return fallback;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.length <= MAX_DATA_IMAGE_CHARS ? trimmed : fallback;
  }
  return text(trimmed, 500) || fallback;
}

async function body(req: Request) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_BODY) throw new Error('body_too_large');
  const raw = await req.text();
  if (raw.length > MAX_BODY) throw new Error('body_too_large');
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw new Error('invalid_json');
  }
}

class HttpError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

function assertDb(db: DB | undefined | null): DB {
  if (!db || typeof db.prepare !== 'function') {
    throw new HttpError('Base de datos D1 no disponible', 503);
  }
  return db;
}

function product(r: ProductRow) {
  return {
    id: r.id,
    name: r.name,
    brand: r.brand,
    category: r.category,
    price: r.price,
    originalPrice: r.original_price ?? undefined,
    normalPrice: r.normal_price ?? undefined,
    promoType: (r.promo_type as 'percentage' | 'special_price' | null) ?? null,
    discountPercent: r.discount_percent ?? undefined,
    specialPrice: r.special_price ?? undefined,
    promoStartDate: r.promo_start_date ?? undefined,
    promoEndDate: r.promo_end_date ?? undefined,
    description: r.description,
    specs: JSON.parse(r.specs_json || '{}'),
    imageUrl: r.image_url,
    additionalImageUrls: JSON.parse(r.additional_images_json || '[]'),
    stock: r.stock,
    active: !!r.active,
    sold: r.sold,
    rating: r.rating,
    reviews: r.reviews_count,
  };
}

function parsedJson(v: unknown, fallback: any) {
  if (v != null && typeof v !== 'string') return v;
  try {
    const x = JSON.parse(typeof v === 'string' ? v : '');
    return x ?? fallback;
  } catch {
    return fallback;
  }
}

function orderShape(x: any) {
  const createdAt = x.created_at || x.date || now();
  const date = String(createdAt).slice(0, 10);
  const paymentMethod = x.paymentMethod || x.payment_method || 'unpaid';
  const shipping = parsedJson(x.shipping_json ?? x.shipping, {});
  return {
    id: x.id,
    userId: x.user_id || x.userId || '',
    userName: x.user_name || x.userName || shipping?.name || 'Cliente TUKI',
    total: Number(x.total) || 0,
    status: x.status || 'pending',
    date,
    paymentMethod,
    payment_method: paymentMethod,
    created_at: createdAt,
    items: parsedJson(x.items_json ?? x.items, []),
    shipping,
  };
}

async function adminUsersList(db: DB) {
  const r = await db
    .prepare(
      `SELECT u.id,u.name,u.email,u.document,u.role,u.active,COALESCE(u.account_status, CASE WHEN u.active=1 THEN 'active' ELSE 'suspended' END) AS account_status,u.created_at,COUNT(o.id) AS order_count,COALESCE(SUM(CASE WHEN o.payment_method <> 'unpaid' AND o.status <> 'cancelled' THEN o.total ELSE 0 END),0) AS paid_spent FROM users u LEFT JOIN orders o ON o.user_id=u.id GROUP BY u.id ORDER BY u.created_at DESC LIMIT 500`,
    )
    .all<any>();
  return r.results.map((x: any) => {
    const orders = Number(x.order_count) || 0;
    const totalSpent = Number(x.paid_spent) || 0;
    return {
      ...x,
      document: x.document || '',
      role: x.role === 'admin' ? 'admin' : 'customer',
      active: !!x.active,
      accountStatus: x.account_status || (x.active ? 'active' : 'suspended'),
      createdAt: String(x.created_at || '').slice(0, 10),
      orders,
      orderCount: orders,
      totalSpent,
      paidSpent: totalSpent,
    };
  });
}

async function allAdminOrders(db: DB) {
  const r = await db
    .prepare(
      'SELECT o.*,u.name AS user_name,u.email FROM orders o LEFT JOIN users u ON u.id=o.user_id ORDER BY o.created_at DESC LIMIT 200',
    )
    .all<any>();
  return r.results.map(orderShape);
}

function getSessionToken(req: Request): string {
  const auth = req.headers.get('Authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  const xToken = req.headers.get('X-Session-Token')?.trim();
  if (xToken) return xToken;
  const raw = req.headers.get('Cookie')?.match(/(?:^|;\s*)tuki_session=([^;]+)/)?.[1];
  return raw ? decodeURIComponent(raw) : '';
}

async function currentUser(req: Request, db: DB): Promise<UserRow | null> {
  const raw = getSessionToken(req);
  if (!raw) return null;
  const h = await digest(raw);
  const u = await db
    .prepare(
      `SELECT u.id,u.name,u.email,u.document,u.role,u.active,COALESCE(u.account_status,'active') AS account_status,u.created_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id_hash=? AND s.expires_at>? AND u.active=1 AND COALESCE(u.account_status,'active')='active'`,
    )
    .bind(h, now())
    .first<UserRow>();
  if (!u) return null;
  return {
    ...u,
    document: u.document || '',
    active: !!u.active,
    accountStatus: u.account_status || 'active',
    createdAt: String(u.created_at || '').slice(0, 10),
  };
}

const DEMO_PAYMENT_LABELS: Record<string, string> = {
  paypal: 'PayPal (demo)',
  card: 'Tarjeta (demo)',
  pse: 'PSE (demo)',
};

async function completeDemoCheckout(req: Request, db: DB, u: UserRow) {
  const b = await body(req);
  if (!b || typeof b !== 'object' || Array.isArray(b)) {
    return fail('solicitud de checkout inválida');
  }
  if (
    Object.keys(b).some(
      (k) => !['paymentMethod', 'shipping', 'simulatedResult'].includes(k),
    )
  ) {
    return fail(
      'checkout demo: envía solo método, dirección y resultado; no se aceptan datos de pago',
    );
  }
  const method = text(b.paymentMethod, 20);
  const methodLabel = DEMO_PAYMENT_LABELS[method];
  if (!methodLabel) return fail('método de pago demo inválido');
  const simulatedResult = text(b.simulatedResult, 20);
  if (simulatedResult === 'declined') {
    return response(
      {
        error:
          'Pago de demostración rechazado; no se creó pedido ni se modificó el inventario.',
      },
      402,
    );
  }
  if (simulatedResult !== 'approved') return fail('resultado de simulación inválido');
  const cart = await db
    .prepare(
      'SELECT c.quantity,p.* FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=? AND p.active=1 ORDER BY p.id',
    )
    .bind(u.id)
    .all<any>();
  if (!cart.results.length) return fail('carrito vacío');
  let subtotal = 0;
  const items = [] as { productId: string; name: string; quantity: number; price: number }[];
  for (const x of cart.results) {
    if (!Number.isInteger(x.quantity) || x.quantity < 1 || x.quantity > x.stock) {
      return fail(`stock insuficiente para ${x.name}`, 409);
    }
    subtotal += x.quantity * x.price;
    items.push({
      productId: x.id,
      name: x.name,
      quantity: x.quantity,
      price: x.price,
    });
  }
  const sh =
    b.shipping && typeof b.shipping === 'object' && !Array.isArray(b.shipping)
      ? b.shipping
      : {};
  const shipping = {
    name: text(sh.name, 100),
    email: text(sh.email, 254).toLowerCase(),
    phone: text(sh.phone, 40),
    address: text(sh.address, 250),
    city: text(sh.city, 100),
  };
  if (
    !shipping.name ||
    !validEmail(shipping.email) ||
    !shipping.phone ||
    !shipping.address ||
    !shipping.city
  ) {
    return fail('datos de envío inválidos');
  }
  const productIds = cart.results.map((x: any) => String(x.id));
  const caseSql = `CASE id ${cart.results.map(() => 'WHEN ? THEN ?').join(' ')} ELSE 0 END`;
  const caseBindings = cart.results.flatMap((x: any) => [x.id, x.quantity]);
  const inSql = productIds.map(() => '?').join(',');
  const updateSql = `UPDATE products SET stock=stock-(${caseSql}),sold=sold+(${caseSql}),updated_at=? WHERE id IN (${inSql}) AND (SELECT COUNT(*) FROM products WHERE id IN (${inSql}) AND active=1 AND stock>=(${caseSql}))=?`;
  const stamp = now();
  const oid = id('ord');
  const insertSql = `INSERT INTO orders(id,user_id,total,status,items_json,shipping_json,payment_method,created_at,updated_at) SELECT ?,?,?, 'confirmed',?,?,?,?,? WHERE changes()=?`;
  const results = (await db.batch([
    db
      .prepare(updateSql)
      .bind(
        ...caseBindings,
        ...caseBindings,
        stamp,
        ...productIds,
        ...productIds,
        ...caseBindings,
        items.length,
      ),
    db
      .prepare(insertSql)
      .bind(
        oid,
        u.id,
        subtotal,
        JSON.stringify(items),
        JSON.stringify(shipping),
        methodLabel,
        stamp,
        stamp,
        items.length,
      ),
    db
      .prepare(
        `DELETE FROM cart_items WHERE user_id=? AND product_id IN (${inSql}) AND changes()=1`,
      )
      .bind(u.id, ...productIds),
  ])) as D1Result[];
  const updated = Number(results?.[0]?.meta?.changes) || 0;
  const inserted = Number(results?.[1]?.meta?.changes) || 0;
  if (updated !== items.length || inserted !== 1) {
    return fail(
      'existencias cambiaron; el pago demo no se completó. Revisa el carrito e inténtalo de nuevo.',
      409,
    );
  }
  const order = orderShape({
    id: oid,
    user_id: u.id,
    user_name: u.name,
    total: subtotal,
    status: 'confirmed',
    payment_method: methodLabel,
    created_at: stamp,
    items,
    shipping,
  });
  const updatedProducts = await db
    .prepare(`SELECT * FROM products WHERE id IN (${inSql})`)
    .bind(...productIds)
    .all<ProductRow>();
  return response(
    {
      order,
      products: updatedProducts.results.map(product),
      demoPayment: { status: 'approved', inventoryUpdated: true, realCharge: false },
    },
    201,
  );
}

async function session(db: DB, userId: string) {
  const raw = randomB64();
  await db
    .prepare(
      'INSERT INTO sessions (id_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)',
    )
    .bind(await digest(raw), userId, new Date(Date.now() + 30 * 86400000).toISOString(), now())
    .run();
  return raw;
}

async function bootstrap(req: Request, db: DB) {
  const u = await currentUser(req, db);
  const isAdmin = u?.role === 'admin';
  const ps = await db
    .prepare(
      isAdmin
        ? 'SELECT * FROM products ORDER BY id'
        : 'SELECT * FROM products WHERE active=1 ORDER BY id',
    )
    .all<ProductRow>();
  const rs = await db
    .prepare(
      'SELECT r.id,r.product_id,r.user_id,u.name AS user_name,r.rating,r.comment,r.media_json,r.created_at FROM reviews r JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC LIMIT 500',
    )
    .all<any>();
  const cart = u
    ? await db
        .prepare(
          'SELECT c.quantity,p.* FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=? AND p.active=1',
        )
        .bind(u.id)
        .all<any>()
    : { results: [] };
  const orders = isAdmin
    ? await allAdminOrders(db)
    : u
      ? (
          await db
            .prepare(
              'SELECT o.id,o.user_id,u.name AS user_name,o.total,o.status,o.items_json,o.shipping_json,o.payment_method,o.created_at FROM orders o LEFT JOIN users u ON u.id=o.user_id WHERE o.user_id=? ORDER BY o.created_at DESC',
            )
            .bind(u.id)
            .all<any>()
        ).results.map(orderShape)
      : [];
  const users = isAdmin ? await adminUsersList(db) : undefined;
  return response({
    products: ps.results.map(product),
    reviews: rs.results.map((x) => ({
      id: x.id,
      productId: x.product_id,
      userId: x.user_id,
      userName: x.user_name,
      rating: x.rating,
      comment: x.comment,
      media: JSON.parse(x.media_json || '[]'),
      createdAt: String(x.created_at || '').slice(0, 10),
    })),
    currentUser: u,
    cart: cart.results.map((x: any) => ({ product: product(x), quantity: x.quantity })),
    orders,
    ...(users ? { users } : {}),
  });
}

async function catalog(db: DB, url: URL) {
  const q = text(url.searchParams.get('q'), 100);
  const cat = text(url.searchParams.get('category'), 30);
  let sql = 'SELECT * FROM products WHERE active=1';
  const args: any[] = [];
  if (q) {
    sql += ' AND (name LIKE ? OR brand LIKE ? OR description LIKE ?)';
    const x = `%${q}%`;
    args.push(x, x, x);
  }
  if (cat) {
    sql += ' AND category=?';
    args.push(cat);
  }
  sql += ' ORDER BY id';
  const rows = await db.prepare(sql).bind(...args).all<ProductRow>();
  return response({ products: rows.results.map(product) });
}

async function summary(req: Request, db: DB) {
  const b = await body(req);
  const pid = text(b.id, 50);
  if (!pid) return fail('id requerido');
  const p = await db
    .prepare(
      'SELECT id,name,brand,category,description FROM products WHERE id=? AND active=1',
    )
    .bind(pid)
    .first<{
      id: string;
      name: string;
      brand: string;
      category: string;
      description: string;
    }>();
  if (!p) return fail('producto no encontrado', 404);
  const description = text(p.description, 400);
  const result = {
    summary: `${text(p.brand, 100)} ${text(p.name, 160)}: ${
      description || 'Producto activo del catálogo de TUKI.'
    }`
      .trim()
      .slice(0, 400),
    idealFor: [] as string[],
    highlights: [] as string[],
    considerations: [] as string[],
  };
  return response(result);
}

async function app(req: Request, env: Env, ctx?: ExecutionContextLike): Promise<Response> {
  const db = assertDb(env?.DB);
  await ensureEmailVerificationSchema(db);
  const url = new URL(req.url);
  const clientIp =
    req.headers.get('CF-Connecting-IP') ||
    req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown';

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return response({ ok: true, service: 'tuki-bikes-api', timestamp: now() });
  }
  if (req.method === 'GET' && url.pathname === '/api/session') {
    const u = await currentUser(req, db);
    return response({ authenticated: !!u, user: u });
  }
  if (req.method === 'GET' && url.pathname === '/api/bootstrap') {
    return bootstrap(req, db);
  }
  if (req.method === 'GET' && url.pathname === '/api/products') {
    return catalog(db, url);
  }
  if (req.method === 'POST' && url.pathname === '/api/ai/product-summary') {
    return summary(req, db);
  }
  if (req.method === 'GET' && url.pathname === '/api/ai/demo-status') {
    return response(privateGeminiDemoStatus(env));
  }
  if (
    req.method === 'POST' &&
    (url.pathname === '/api/ai/advisor' || url.pathname === '/api/ai/product-chat')
  ) {
    return privateGeminiGroundingRoute(req, env, ctx);
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/register') {
    const b = await body(req);
    return registerWithEmailVerification(env, b, clientIp, ctx);
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/verify-email') {
    const b = await body(req);
    return verifyEmailCode(env, b?.email, b?.code, clientIp);
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/resend-verification') {
    const b = await body(req);
    return resendEmailVerificationCode(env, b?.email, clientIp, ctx);
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/password-reset/request') {
    const b = await body(req);
    return requestPasswordReset(env, b?.email, clientIp, ctx);
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/password-reset/confirm') {
    const b = await body(req);
    return confirmPasswordReset(
      env,
      b?.code ?? b?.token,
      b?.password,
      clientIp,
      b?.email,
    );
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/login') {
    const b = await body(req);
    const email = text(b.email, 254).toLowerCase();
    const pw = typeof b.password === 'string' ? b.password : '';
    if (!validEmail(email) || pw.length < 1 || pw.length > 128) {
      return fail('credenciales inválidas', 401);
    }
    const row = await db
      .prepare(
        "SELECT *, COALESCE(account_status, CASE WHEN active=1 THEN 'active' ELSE 'suspended' END) AS resolved_status FROM users WHERE lower(email)=lower(?)",
      )
      .bind(email)
      .first<any>();
    if (!row) return fail('credenciales inválidas', 401);
    if (!(await verifyPassword(pw, row))) return fail('credenciales inválidas', 401);
    if (row.resolved_status === 'pending') {
      return response(
        {
          error: 'Debes verificar tu correo electrónico antes de iniciar sesión.',
          needsVerification: true,
          email: row.email,
        },
        403,
      );
    }
    if (!row.active || row.resolved_status === 'suspended') {
      return fail('cuenta desactivada', 403);
    }
    const s = await session(db, row.id);
    const users = row.role === 'admin' ? await adminUsersList(db) : undefined;
    return response(
      {
        user: {
          id: row.id,
          name: row.name,
          email: row.email,
          document: row.document || '',
          role: row.role,
          active: true,
          accountStatus: 'active',
          createdAt: String(row.created_at || '').slice(0, 10),
          orders: 0,
          totalSpent: 0,
        },
        ...(users ? { users } : {}),
        sessionToken: s,
      },
      200,
      { 'set-cookie': cookie('tuki_session', s, 2592000) },
    );
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/google') {
    const b = await body(req);
    const email = text(b.email, 254).toLowerCase();
    const name = text(b.name, 100) || email.split('@')[0] || 'Usuario Google';
    if (!validEmail(email)) return fail('correo de Google inválido', 400);
    const existing = await db
      .prepare(
        "SELECT *, COALESCE(account_status, CASE WHEN active=1 THEN 'active' ELSE 'suspended' END) AS resolved_status FROM users WHERE lower(email)=lower(?)",
      )
      .bind(email)
      .first<any>();
    if (existing) {
      if (existing.resolved_status === 'pending') {
        await db
          .prepare("UPDATE users SET active=1,account_status='active' WHERE id=?")
          .bind(existing.id)
          .run();
      } else if (!existing.active) {
        return fail('cuenta desactivada', 403);
      }
      const s = await session(db, existing.id);
      const users = await adminUsersList(db);
      return response(
        {
          user: {
            id: existing.id,
            name: existing.name,
            email: existing.email,
            document: existing.document || '',
            role: existing.role,
            active: true,
            accountStatus: 'active',
            createdAt: String(existing.created_at || '').slice(0, 10),
            orders: 0,
            totalSpent: 0,
          },
          users,
          sessionToken: s,
        },
        200,
        { 'set-cookie': cookie('tuki_session', s, 2592000) },
      );
    }
    const ph = await passwordHash(randomB64(24));
    const uid = id('usr');
    const rawSession = randomB64();
    const stamp = now();
    await db
      .prepare(
        "INSERT INTO users(id,name,email,password_hash,password_salt,password_iterations,role,active,account_status,created_at) VALUES(?,?,?,?,?,?,'customer',1,'active',?)",
      )
      .bind(uid, name, email, ph.hash, ph.salt, ph.iterations, stamp)
      .run();
    await db
      .prepare(
        'INSERT INTO sessions (id_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)',
      )
      .bind(await digest(rawSession), uid, new Date(Date.now() + 30 * 86400000).toISOString(), stamp)
      .run();
    const users = await adminUsersList(db);
    return response(
      {
        user: {
          id: uid,
          name,
          email,
          document: '',
          role: 'customer',
          active: true,
          accountStatus: 'active',
          createdAt: stamp.slice(0, 10),
          orders: 0,
          totalSpent: 0,
        },
        users,
        sessionToken: rawSession,
      },
      201,
      { 'set-cookie': cookie('tuki_session', rawSession, 2592000) },
    );
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
    const raw = getSessionToken(req);
    if (raw) {
      await db.prepare('DELETE FROM sessions WHERE id_hash=?').bind(await digest(raw)).run();
    }
    return response({ ok: true }, 200, { 'set-cookie': cookie('tuki_session', '', 0) });
  }

  const u = await currentUser(req, db);

  if (req.method === 'POST' && url.pathname === '/api/payments/wompi') {
    if (!u) return fail('autenticación requerida', 401);
    const b = await body(req);
    if (
      Object.keys(b || {}).some((k) =>
        /pan|cvv|cvc|card(number)?|security/i.test(k),
      )
    ) {
      return fail('no se aceptan datos de tarjeta', 400);
    }
    if (
      env.WOMPI_ENV !== 'sandbox' ||
      !env.WOMPI_PUBLIC_KEY ||
      !env.WOMPI_INTEGRITY_SECRET
    ) {
      return fail('Wompi sandbox no configurado; el pedido permanece pending', 503);
    }
    return fail(
      'Wompi sandbox requiere integración de checkout alojado y webhook firmado',
      501,
    );
  }

  if (req.method === 'POST' && url.pathname === '/api/checkout/demo') {
    if (env.TUKI_DEPLOYMENT_STAGE !== 'private-demo') {
      return fail('checkout demo disponible solo en copia privada', 404);
    }
    if (!u) return fail('autenticación requerida', 401);
    return completeDemoCheckout(req, db, u);
  }

  if (req.method === 'POST' && url.pathname === '/api/contact') {
    const b = await body(req);
    const name = text(b?.name, 100);
    const email = text(b?.email, 254).toLowerCase();
    const message = text(b?.message, 2000);
    if (!name || !validEmail(email) || !message) {
      return fail('Completa tu nombre, correo y mensaje.', 400);
    }
    return response({ ok: true, message: 'Mensaje enviado correctamente.' });
  }

  if (!u) return fail('autenticación requerida', 401);

  if (
    req.method === 'PATCH' &&
    (url.pathname === '/api/me' || url.pathname === '/api/profile')
  ) {
    const b = await body(req);
    const name = text(b.name, 100);
    const email = text(b.email, 254).toLowerCase();
    const nextDoc =
      typeof b.document === 'string' ? b.document.replace(/\D/g, '').slice(0, 30) : undefined;
    if (name.length < 2 || !validEmail(email)) {
      return fail('datos de perfil inválidos');
    }
    const other = await db
      .prepare('SELECT id FROM users WHERE lower(email)=lower(?) AND id<>?')
      .bind(email, u.id)
      .first();
    if (other) return fail('correo ya registrado', 409);
    if (nextDoc !== undefined) {
      await db
        .prepare('UPDATE users SET name=?,email=?,document=? WHERE id=?')
        .bind(name, email, nextDoc || null, u.id)
        .run();
    } else {
      await db
        .prepare('UPDATE users SET name=?,email=? WHERE id=?')
        .bind(name, email, u.id)
        .run();
    }
    const users = await adminUsersList(db);
    const updatedUser = users.find((item: any) => item.id === u.id) || {
      id: u.id,
      name,
      email,
      document: nextDoc ?? u.document ?? '',
      role: u.role,
      active: !!u.active,
      accountStatus: 'active',
      createdAt: u.createdAt,
    };
    return response({ user: updatedUser, users });
  }

  if (
    req.method === 'POST' &&
    (url.pathname === '/api/me/password' || url.pathname === '/api/profile/password')
  ) {
    const b = await body(req);
    const current = typeof b.currentPassword === 'string' ? b.currentPassword : '';
    const next = typeof b.newPassword === 'string' ? b.newPassword : '';
    if (!isValidNewPassword(next)) return fail(PASSWORD_POLICY_ERROR);
    const row = await db
      .prepare(
        'SELECT password_hash,password_salt,password_iterations FROM users WHERE id=? AND active=1',
      )
      .bind(u.id)
      .first<any>();
    if (!row || !(await verifyPassword(current, row))) {
      return fail('contraseña actual inválida', 401);
    }
    const ph = await passwordHash(next);
    const raw = getSessionToken(req);
    const sessionHash = await digest(raw);
    await db.batch([
      db
        .prepare(
          'UPDATE users SET password_hash=?,password_salt=?,password_iterations=? WHERE id=?',
        )
        .bind(ph.hash, ph.salt, ph.iterations, u.id),
      db
        .prepare('DELETE FROM sessions WHERE user_id=? AND id_hash<>?')
        .bind(u.id, sessionHash),
      db.prepare('DELETE FROM password_reset_tokens WHERE user_id=?').bind(u.id),
    ]);
    return response({ ok: true, otherSessionsRevoked: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/cart') {
    const r = await db
      .prepare(
        'SELECT c.quantity,p.* FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=? AND p.active=1',
      )
      .bind(u.id)
      .all<any>();
    return response({
      items: r.results.map((x) => ({ product: product(x), quantity: x.quantity })),
    });
  }

  if ((req.method === 'POST' || req.method === 'PUT') && url.pathname === '/api/cart') {
    const b = await body(req);
    const pid = text(b.productId, 50);
    const qty = Number(b.quantity);
    if (!pid || !Number.isInteger(qty) || qty < 1 || qty > 20) {
      return fail('carrito inválido');
    }
    const p = await db
      .prepare('SELECT id,stock,active FROM products WHERE id=?')
      .bind(pid)
      .first<{ id: string; stock: number; active: number }>();
    if (!p || !p.active || p.stock < qty) return fail('producto no disponible', 409);
    await db
      .prepare(
        'INSERT INTO cart_items(user_id,product_id,quantity,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,product_id) DO UPDATE SET quantity=excluded.quantity,updated_at=excluded.updated_at',
      )
      .bind(u.id, pid, qty, now())
      .run();
    return response({ ok: true });
  }

  if (req.method === 'DELETE' && url.pathname.startsWith('/api/cart/')) {
    await db
      .prepare('DELETE FROM cart_items WHERE user_id=? AND product_id=?')
      .bind(u.id, text(url.pathname.split('/').pop(), 50))
      .run();
    return response({ ok: true });
  }

  if (req.method === 'POST' && url.pathname === '/api/orders') {
    const b = await body(req);
    if (b?.simulatedResult === 'declined') {
      return response(
        { error: 'Pago de demostración rechazado; no se creó el pedido.' },
        402,
      );
    }
    let subtotal = 0;
    const items: { productId: string; name: string; quantity: number; price: number }[] = [];
    if (Array.isArray(b?.items) && b.items.length > 0) {
      for (const rawItem of b.items) {
        const pid = text(rawItem?.productId || rawItem?.id, 50);
        const qty = Number(rawItem?.quantity);
        if (!pid || !Number.isInteger(qty) || qty < 1 || qty > 20) {
          return fail('artículos de pedido inválidos', 400);
        }
        const p = await db
          .prepare('SELECT id,name,price,stock,active FROM products WHERE id=?')
          .bind(pid)
          .first<{
            id: string;
            name: string;
            price: number;
            stock: number;
            active: number;
          }>();
        if (p) {
          if (!p.active || p.stock < qty) {
            return fail(`stock insuficiente para ${p.name}`, 409);
          }
          subtotal += qty * Number(p.price);
          items.push({
            productId: p.id,
            name: p.name,
            quantity: qty,
            price: Number(p.price),
          });
        } else {
          const fallbackName = text(rawItem?.name, 160) || 'Producto TUKI';
          const fallbackPrice = Math.max(0, Math.round(Number(rawItem?.price) || 0));
          subtotal += qty * fallbackPrice;
          items.push({
            productId: pid,
            name: fallbackName,
            quantity: qty,
            price: fallbackPrice,
          });
        }
      }
    } else {
      const cart = await db
        .prepare(
          'SELECT c.quantity,p.* FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=? AND p.active=1',
        )
        .bind(u.id)
        .all<any>();
      if (!cart.results.length) return fail('carrito vacío');
      for (const x of cart.results) {
        if (!Number.isInteger(x.quantity) || x.quantity < 1 || x.quantity > x.stock) {
          return fail(`stock insuficiente para ${x.name}`, 409);
        }
        subtotal += x.quantity * x.price;
        items.push({
          productId: x.id,
          name: x.name,
          quantity: x.quantity,
          price: x.price,
        });
      }
    }
    const sh = b.shipping && typeof b.shipping === 'object' ? b.shipping : {};
    const shipping = {
      name: text(sh.name, 100),
      email: text(sh.email, 254).toLowerCase(),
      phone: text(sh.phone, 40),
      address: text(sh.address, 250),
      city: text(sh.city, 100),
    };
    if (
      !shipping.name ||
      !validEmail(shipping.email) ||
      !shipping.phone ||
      !shipping.address ||
      !shipping.city
    ) {
      return fail('datos de envío inválidos');
    }
    const rawMethod = text(b.paymentMethod, 40);
    const paymentMethod = rawMethod || 'unpaid';
    const orderStatus = rawMethod ? 'confirmed' : 'pending';
    const oid = id('ord');
    const stamp = now();
    for (const item of items) {
      await db
        .prepare(
          'UPDATE products SET stock= CASE WHEN stock>=? THEN stock-? ELSE 0 END, sold=sold+?, updated_at=? WHERE id=?',
        )
        .bind(item.quantity, item.quantity, item.quantity, stamp, item.productId)
        .run();
    }
    await db
      .prepare(
        `INSERT INTO orders(id,user_id,total,status,items_json,shipping_json,payment_method,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        oid,
        u.id,
        subtotal,
        orderStatus,
        JSON.stringify(items),
        JSON.stringify(shipping),
        paymentMethod,
        stamp,
        stamp,
      )
      .run();
    await db.prepare('DELETE FROM cart_items WHERE user_id=?').bind(u.id).run();
    const order = orderShape({
      id: oid,
      user_id: u.id,
      user_name: u.name,
      total: subtotal,
      status: orderStatus,
      payment_method: paymentMethod,
      created_at: stamp,
      items,
      shipping,
    });
    const ps = await db
      .prepare(
        u.role === 'admin'
          ? 'SELECT * FROM products ORDER BY id'
          : 'SELECT * FROM products WHERE active=1 ORDER BY id',
      )
      .all<ProductRow>();
    const users = await adminUsersList(db);
    return response({ order, products: ps.results.map(product), users }, 201);
  }

  if (req.method === 'GET' && url.pathname === '/api/orders') {
    const r = await db
      .prepare(
        'SELECT o.id,o.user_id,u.name AS user_name,o.total,o.status,o.items_json,o.shipping_json,o.payment_method,o.created_at FROM orders o LEFT JOIN users u ON u.id=o.user_id WHERE o.user_id=? ORDER BY o.created_at DESC',
      )
      .bind(u.id)
      .all<any>();
    return response({ orders: r.results.map(orderShape) });
  }

  if (req.method === 'POST' && url.pathname === '/api/reviews') {
    const b = await body(req);
    const pid = text(b.productId, 50);
    if (!pid) return fail('productId requerido');
    const synthetic = new Request(
      new URL(`/api/products/${encodeURIComponent(pid)}/reviews`, req.url),
      {
        method: 'POST',
        headers: req.headers,
        body: JSON.stringify(b),
      },
    );
    return app(synthetic, env, ctx);
  }

  if (
    req.method === 'POST' &&
    url.pathname.startsWith('/api/products/') &&
    url.pathname.endsWith('/reviews')
  ) {
    const pid = text(url.pathname.split('/')[3], 50);
    const b = await body(req);
    const rating = Number(b.rating);
    const comment = text(b.comment, 1000);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !comment) {
      return fail('reseña inválida');
    }
    if (
      !(await db
        .prepare('SELECT id FROM products WHERE id=? AND active=1')
        .bind(pid)
        .first())
    ) {
      return fail('producto no encontrado', 404);
    }
    const rid = id('rev');
    const stamp = now();
    await db
      .prepare(
        'INSERT INTO reviews(id,product_id,user_id,rating,comment,media_json,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(product_id,user_id) DO UPDATE SET rating=excluded.rating,comment=excluded.comment,created_at=excluded.created_at',
      )
      .bind(rid, pid, u.id, rating, comment, '[]', stamp)
      .run();
    const stats = await db
      .prepare(
        'SELECT COUNT(*) AS cnt, COALESCE(AVG(rating), 5.0) AS avg_rating FROM reviews WHERE product_id=?',
      )
      .bind(pid)
      .first<{ cnt: number; avg_rating: number }>();
    if (stats) {
      await db
        .prepare('UPDATE products SET rating=?, reviews_count=?, updated_at=? WHERE id=?')
        .bind(
          Math.round(Number(stats.avg_rating) * 10) / 10,
          Number(stats.cnt) || 1,
          stamp,
          pid,
        )
        .run();
    }
    const rs = await db
      .prepare(
        'SELECT r.id,r.product_id,r.user_id,u.name AS user_name,r.rating,r.comment,r.media_json,r.created_at FROM reviews r JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC LIMIT 500',
      )
      .all<any>();
    const ps = await db
      .prepare(
        u.role === 'admin'
          ? 'SELECT * FROM products ORDER BY id'
          : 'SELECT * FROM products WHERE active=1 ORDER BY id',
      )
      .all<ProductRow>();
    return response(
      {
        id: rid,
        review: {
          id: rid,
          productId: pid,
          userId: u.id,
          userName: u.name,
          rating,
          comment,
          media: [],
          createdAt: stamp.slice(0, 10),
        },
        reviews: rs.results.map((x) => ({
          id: x.id,
          productId: x.product_id,
          userId: x.user_id,
          userName: x.user_name,
          rating: x.rating,
          comment: x.comment,
          media: JSON.parse(x.media_json || '[]'),
          createdAt: String(x.created_at || '').slice(0, 10),
        })),
        products: ps.results.map(product),
      },
      201,
    );
  }

  if (u.role !== 'admin') return fail('operación administrativa requerida', 403);

  if (req.method === 'GET' && url.pathname === '/api/admin/users') {
    return response({ users: await adminUsersList(db) });
  }

  if (req.method === 'PATCH' && url.pathname.startsWith('/api/admin/users/')) {
    const uid = text(url.pathname.split('/').pop(), 80);
    const b = await body(req);
    if (!uid) return fail('usuario inválido', 400);
    const existing = await db.prepare('SELECT id FROM users WHERE id=?').bind(uid).first();
    if (!existing) return fail('usuario no encontrado', 404);
    if (typeof b.active === 'boolean') {
      await db
        .prepare('UPDATE users SET active=?,account_status=? WHERE id=?')
        .bind(b.active ? 1 : 0, b.active ? 'active' : 'suspended', uid)
        .run();
      if (!b.active) {
        await db.prepare('DELETE FROM sessions WHERE user_id=?').bind(uid).run();
      }
    }
    if (b.role === 'admin' || b.role === 'customer') {
      await db.prepare('UPDATE users SET role=? WHERE id=?').bind(b.role, uid).run();
    }
    const users = await adminUsersList(db);
    const updatedUser = users.find((item: any) => item.id === uid) || null;
    return response({ ok: true, user: updatedUser, users });
  }

  if (req.method === 'GET' && url.pathname === '/api/admin/products') {
    const r = await db.prepare('SELECT * FROM products ORDER BY id').all<ProductRow>();
    return response({ products: r.results.map(product) });
  }

  if (req.method === 'POST' && url.pathname === '/api/admin/products') {
    const b = await body(req);
    const name = text(b.name, 160);
    const brand = text(b.brand, 100);
    const category = text(b.category, 40) || 'Mountain';
    const price = Math.round(Number(b.price) || 0);
    if (!name || !brand || price <= 0) return fail('datos de producto inválidos', 400);
    const originalPrice =
      typeof b.originalPrice === 'number' &&
      Number.isFinite(b.originalPrice) &&
      b.originalPrice > 0
        ? Math.round(b.originalPrice)
        : null;
    const description = text(b.description, 2000);
    const imageUrl = sanitizeProductImage(b.imageUrl, DEFAULT_PRODUCT_IMAGE);
    const stock = Math.max(0, Math.trunc(Number(b.stock) || 0));
    const active = b.active === false ? 0 : 1;
    const specsJson =
      b.specs && typeof b.specs === 'object' && !Array.isArray(b.specs)
        ? JSON.stringify(b.specs)
        : '{}';
    const pid = id('p');
    const stamp = now();
    await db
      .prepare(
        'INSERT INTO products(id,name,brand,category,price,original_price,description,specs_json,image_url,additional_images_json,stock,active,sold,rating,reviews_count,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,5.0,0,?,?)',
      )
      .bind(
        pid,
        name,
        brand,
        category,
        price,
        originalPrice,
        description,
        specsJson,
        imageUrl,
        '[]',
        stock,
        active,
        stamp,
        stamp,
      )
      .run();
    const r = await db.prepare('SELECT * FROM products ORDER BY id').all<ProductRow>();
    const all = r.results.map(product);
    return response({ ok: true, product: all.find((x) => x.id === pid) || null, products: all }, 201);
  }

  if (req.method === 'PATCH' && url.pathname.startsWith('/api/admin/products/')) {
    const pid = text(url.pathname.split('/').pop(), 50);
    const b = await body(req);
    const existing = await db
      .prepare('SELECT * FROM products WHERE id=?')
      .bind(pid)
      .first<ProductRow>();
    if (!existing) return fail('producto no encontrado', 404);
    const nextName =
      typeof b.name === 'string' && b.name.trim() ? text(b.name, 160) : existing.name;
    const nextBrand =
      typeof b.brand === 'string' && b.brand.trim() ? text(b.brand, 100) : existing.brand;
    const nextCategory =
      typeof b.category === 'string' && b.category.trim()
        ? text(b.category, 40)
        : existing.category;
    const nextPrice =
      typeof b.price === 'number' && Number.isFinite(b.price) && b.price >= 0
        ? Math.round(b.price)
        : existing.price;
    const nextOriginalPrice =
      'originalPrice' in b
        ? b.originalPrice === null
          ? null
          : typeof b.originalPrice === 'number' &&
              Number.isFinite(b.originalPrice) &&
              b.originalPrice > 0
            ? Math.round(b.originalPrice)
            : existing.original_price
        : existing.original_price;
    const nextNormalPrice =
      'normalPrice' in b
        ? b.normalPrice === null
          ? null
          : typeof b.normalPrice === 'number' &&
              Number.isFinite(b.normalPrice) &&
              b.normalPrice > 0
            ? Math.round(b.normalPrice)
            : existing.normal_price
        : existing.normal_price;
    const nextPromoType =
      'promoType' in b
        ? b.promoType === 'percentage' || b.promoType === 'special_price'
          ? b.promoType
          : null
        : existing.promo_type;
    const nextDiscountPercent =
      'discountPercent' in b
        ? b.discountPercent === null || b.discountPercent === undefined
          ? null
          : typeof b.discountPercent === 'number' &&
              Number.isFinite(b.discountPercent) &&
              b.discountPercent > 0 &&
              b.discountPercent < 100
            ? Math.round(b.discountPercent)
            : existing.discount_percent
        : existing.discount_percent;
    const nextSpecialPrice =
      'specialPrice' in b
        ? b.specialPrice === null || b.specialPrice === undefined
          ? null
          : typeof b.specialPrice === 'number' &&
              Number.isFinite(b.specialPrice) &&
              b.specialPrice > 0
            ? Math.round(b.specialPrice)
            : existing.special_price
        : existing.special_price;
    const nextPromoStartDate =
      'promoStartDate' in b
        ? b.promoStartDate === null || b.promoStartDate === undefined
          ? null
          : text(b.promoStartDate, 20) || null
        : existing.promo_start_date;
    const nextPromoEndDate =
      'promoEndDate' in b
        ? b.promoEndDate === null || b.promoEndDate === undefined
          ? null
          : text(b.promoEndDate, 20) || null
        : existing.promo_end_date;
    const nextDescription =
      typeof b.description === 'string' ? text(b.description, 2000) : existing.description;
    const nextImageUrl =
      typeof b.imageUrl === 'string'
        ? sanitizeProductImage(b.imageUrl, existing.image_url)
        : existing.image_url;
    const nextStock =
      typeof b.stock === 'number' && Number.isInteger(b.stock) && b.stock >= 0
        ? b.stock
        : existing.stock;
    const nextActive = typeof b.active === 'boolean' ? (b.active ? 1 : 0) : existing.active;
    const nextSpecsJson =
      b.specs && typeof b.specs === 'object' && !Array.isArray(b.specs)
        ? JSON.stringify(b.specs)
        : existing.specs_json;
    await db
      .prepare(
        'UPDATE products SET name=?,brand=?,category=?,price=?,original_price=?,normal_price=?,promo_type=?,discount_percent=?,special_price=?,promo_start_date=?,promo_end_date=?,description=?,specs_json=?,image_url=?,stock=?,active=?,updated_at=? WHERE id=?',
      )
      .bind(
        nextName,
        nextBrand,
        nextCategory,
        nextPrice,
        nextOriginalPrice,
        nextNormalPrice,
        nextPromoType,
        nextDiscountPercent,
        nextSpecialPrice,
        nextPromoStartDate,
        nextPromoEndDate,
        nextDescription,
        nextSpecsJson,
        nextImageUrl,
        nextStock,
        nextActive,
        now(),
        pid,
      )
      .run();
    const r = await db.prepare('SELECT * FROM products ORDER BY id').all<ProductRow>();
    const all = r.results.map(product);
    return response({ ok: true, product: all.find((x) => x.id === pid) || null, products: all });
  }

  if (req.method === 'GET' && url.pathname === '/api/admin/orders') {
    return response({ orders: await allAdminOrders(db) });
  }

  if (req.method === 'PATCH' && url.pathname.startsWith('/api/admin/orders/')) {
    const b = await body(req);
    const status = text(b.status, 20);
    const oid = text(url.pathname.split('/').pop(), 60);
    if (!['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'].includes(status)) {
      return fail('estado inválido');
    }
    await db
      .prepare('UPDATE orders SET status=?,updated_at=? WHERE id=?')
      .bind(status, now(), oid)
      .run();
    return response({
      ok: true,
      orders: await allAdminOrders(db),
      users: await adminUsersList(db),
    });
  }

  return fail('ruta no encontrada', 404);
}

export default {
  async fetch(req: Request, env: Env, ctx?: ExecutionContextLike): Promise<Response> {
    try {
      if (new URL(req.url).pathname.startsWith('/api/')) return await app(req, env, ctx);
      return env.ASSETS.fetch(req);
    } catch (e: any) {
      if (e instanceof HttpError) return fail(e.message, e.status);
      if (e?.message === 'body_too_large') return fail('cuerpo demasiado grande', 413);
      if (e?.message === 'invalid_json') return fail('JSON inválido', 400);
      console.error('request failed', e?.message || 'unknown');
      return fail(`Base de datos D1 no disponible (${e?.message || 'error interno'})`, 503);
    }
  },
};
