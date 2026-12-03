import dns from 'node:dns';
import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { initialProducts, initialUsers, initialOrders } from '../frontend/src/data';
import type {
  CartItem,
  Category,
  ContactMessage,
  Order,
  OrderShipping,
  OrderStatus,
  Product,
  ProductReview,
  PromoType,
  User,
} from '../frontend/src/types';
import { isValidNewPassword, PASSWORD_POLICY_ERROR } from '../frontend/src/utils/passwordPolicy';
import { isValidEmail, EMAIL_FORMAT_ERROR } from '../frontend/src/utils/emailValidation';
import { resolveProductPricing } from '../frontend/src/utils/promotions';
import { DEFAULT_PRODUCT_IMAGE } from '../frontend/src/utils/catalogImages';
import { comprobarConexion, cargarEstado, guardarEstado, type CuentaAlmacenada } from './src/mysqlStorage';

dns.setDefaultResultOrder('ipv4first');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const RESET_TTL_MS = 30 * 60 * 1000; // 30 minutos (HU02 / CU-16)
const VERIFY_TTL_MS = 30 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const MAX_RESET_REQUESTS_PER_WINDOW = 3;

function sendJson(res: Response, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  void vaciarColaBaseDatos().then(() => {
    if (res.headersSent || res.writableEnded) return;
    res
      .status(status)
      .set({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, max-age=0',
        Pragma: 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(payload);
  }).catch((error: unknown) => {
    console.error('No se pudo guardar la información en MySQL:', error);
    if (res.headersSent || res.writableEnded) return;
    res.status(503).set({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    }).send(JSON.stringify({ error: 'No se pudo guardar la información en MySQL. Revisa la conexión y vuelve a intentarlo.' }));
  });
}

function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password: string, hash: string, salt: string): boolean {
  if (!hash || !salt) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

interface StoredAccount {
  user: User;
  passwordHash: string;
  passwordSalt: string;
}

const accountsByEmail = new Map<string, StoredAccount>();

function saveAccountsToDisk() {
  programarGuardadoMySQL();
}

function seedAccounts() {
  for (const u of initialUsers) {
    const email = u.email.trim().toLowerCase();
    if (accountsByEmail.has(email)) continue;
    const rawPass = email === 'admints@tukibikes.com' ? 'Tuk1B1k3S4DM1n!' : 'BikeStore2026!';
    const { hash, salt } = hashPassword(rawPass);
    accountsByEmail.set(email, {
      user: { ...u, email },
      passwordHash: hash,
      passwordSalt: salt,
    });
  }

  if (!accountsByEmail.has('admints@tukibikes.com')) {
    const adminPass = hashPassword('Tuk1B1k3S4DM1n!');
    accountsByEmail.set('admints@tukibikes.com', {
      user: {
        id: 'usr_admin_tuki',
        name: 'Administrador TUKI',
        document: '1000000001',
        email: 'admints@tukibikes.com',
        role: 'admin',
        active: true,
        accountStatus: 'active',
        createdAt: new Date().toISOString().slice(0, 10),
        orders: 0,
        totalSpent: 0,
      },
      passwordHash: adminPass.hash,
      passwordSalt: adminPass.salt,
    });
  }
}

let storeProducts: Product[] = initialProducts.map((p) => resolveProductPricing({ ...p }));
let storeOrders: Order[] = initialOrders.map((o) => ({ ...o }));
let storeReviews: ProductReview[] = [];
let storeContacts: ContactMessage[] = [];
const cartsByUserId = new Map<string, CartItem[]>();

function saveStoreToDisk() {
  programarGuardadoMySQL();
}

const initialAdditionalImagesById = new Map<string, string[]>(
  initialProducts
    .filter((p) => Array.isArray(p.additionalImageUrls) && p.additionalImageUrls.length > 0)
    .map((p) => [p.id, p.additionalImageUrls!]),
);

function getSyncedProducts(): Product[] {
  const today = new Date().toISOString().slice(0, 10);
  return storeProducts.map((p) => {
    const withGallery =
      p.additionalImageUrls === undefined && initialAdditionalImagesById.has(p.id)
        ? { ...p, additionalImageUrls: initialAdditionalImagesById.get(p.id) }
        : p;
    return resolveProductPricing(withGallery, today);
  });
}

interface TokenRecord {
  codeHash: string;
  expiresAt: number;
}

const resetTokensByEmail = new Map<string, TokenRecord>();
const emailVerifyTokensByEmail = new Map<string, TokenRecord>();
const rateLimitByKey = new Map<string, number[]>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const attempts = (rateLimitByKey.get(key) || []).filter((ts) => ts > windowStart);
  if (attempts.length >= MAX_RESET_REQUESTS_PER_WINDOW) {
    rateLimitByKey.set(key, attempts);
    return false;
  }
  attempts.push(now);
  rateLimitByKey.set(key, attempts);
  return true;
}

const sessionsByTokenHash = new Map<string, { email: string; expiresAt: number }>();

let baseDatosLista = false;
let colaEscriturasMySQL: Promise<void> = Promise.resolve();
let ultimoErrorMySQL: unknown = null;

function capturarEstadoActual() {
  const cuentas: CuentaAlmacenada[] = Array.from(accountsByEmail.values()).map((cuenta) => ({
    user: { ...cuenta.user },
    passwordHash: cuenta.passwordHash,
    passwordSalt: cuenta.passwordSalt,
  }));
  const productos = storeProducts.map((producto) => ({
    ...producto,
    specs: { ...producto.specs },
    additionalImageUrls: producto.additionalImageUrls ? [...producto.additionalImageUrls] : [],
  }));
  const pedidos = storeOrders.map((pedido) => ({
    ...pedido,
    items: pedido.items.map((item) => ({ ...item })),
    shipping: pedido.shipping ? { ...pedido.shipping } : undefined,
  }));
  const resenas = storeReviews.map((resena) => ({ ...resena, media: [...resena.media] }));
  const mensajes = storeContacts.map((mensaje) => ({ ...mensaje }));
  const carritos = Array.from(cartsByUserId.entries()).map(([id, items]) => [
    id,
    items.map((item) => ({
      ...item,
      product: { ...item.product, specs: { ...item.product.specs } },
    })),
  ] as [string, CartItem[]]);
  const sesiones = Array.from(sessionsByTokenHash.entries()).map(([hash, sesion]) => [hash, { ...sesion }] as [string, { email: string; expiresAt: number }]);
  const verificaciones = Array.from(emailVerifyTokensByEmail.entries()).map(([email, token]) => [email, { ...token }] as [string, TokenRecord]);
  const restablecimientos = Array.from(resetTokensByEmail.entries()).map(([email, token]) => [email, { ...token }] as [string, TokenRecord]);
  return { cuentas, productos, pedidos, resenas, mensajes, carritos, sesiones, verificaciones, restablecimientos };
}

function programarGuardadoMySQL() {
  if (!baseDatosLista) return;
  const snapshot = capturarEstadoActual();
  colaEscriturasMySQL = colaEscriturasMySQL.then(async () => {
    await guardarEstado(snapshot);
    ultimoErrorMySQL = null;
  }).catch((error: unknown) => {
    ultimoErrorMySQL = error;
    console.error('Error guardando datos en MySQL:', error);
  });
}

async function vaciarColaBaseDatos(): Promise<void> {
  await colaEscriturasMySQL;
  if (ultimoErrorMySQL) {
    throw ultimoErrorMySQL;
  }
}

function saveSessionsToDisk() {
  programarGuardadoMySQL();
}

function getSessionToken(req: Request): string {
  const auth = req.headers.authorization || '';
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  const xToken = req.headers['x-session-token'];
  if (typeof xToken === 'string' && xToken.trim()) {
    return xToken.trim();
  }
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === 'tuki_session') return decodeURIComponent(v.join('='));
  }
  return '';
}

function getCurrentServerUser(req: Request): User | null {
  const token = getSessionToken(req);
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const session = sessionsByTokenHash.get(tokenHash);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessionsByTokenHash.delete(tokenHash);
    saveSessionsToDisk();
    return null;
  }
  const acc = accountsByEmail.get(session.email);
  if (!acc || !acc.user.active || acc.user.accountStatus !== 'active') {
    return null;
  }
  return acc.user;
}

function requireAuth(req: Request, res: Response): User | null {
  const user = getCurrentServerUser(req);
  if (!user) {
    sendJson(res, 401, { error: 'Autenticación requerida' });
    return null;
  }
  return user;
}

function requireAdmin(req: Request, res: Response): User | null {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (user.role !== 'admin') {
    sendJson(res, 403, { error: 'No tienes permisos para acceder a esta funcionalidad' });
    return null;
  }
  return user;
}

function issueSessionCookie(res: Response, email: string, rememberMe = true): string {
  const token = crypto.randomBytes(24).toString('hex');
  const tokenHash = sha256Hex(token);
  const ttlMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  sessionsByTokenHash.set(tokenHash, {
    email: email.trim().toLowerCase(),
    expiresAt: Date.now() + ttlMs,
  });
  saveSessionsToDisk();
  const maxAgePart = rememberMe ? '; Max-Age=2592000' : '';
  res.setHeader('Set-Cookie', `tuki_session=${token}; HttpOnly; Path=/; SameSite=Lax${maxAgePart}`);
  return token;
}

function clearSessionCookie(req: Request, res: Response) {
  const token = getSessionToken(req);
  if (token) {
    sessionsByTokenHash.delete(sha256Hex(token));
    saveSessionsToDisk();
  }
  res.setHeader('Set-Cookie', 'tuki_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}

function revokeAllSessionsForEmail(email: string) {
  const target = email.trim().toLowerCase();
  for (const [tokenHash, sess] of sessionsByTokenHash.entries()) {
    if (sess.email === target) {
      sessionsByTokenHash.delete(tokenHash);
    }
  }
  saveSessionsToDisk();
}

function getAllUsersList(): User[] {
  const list = Array.from(accountsByEmail.values()).map((a) => {
    const u = a.user;
    const paidOrders = storeOrders.filter(
      (o) =>
        o.userId === u.id &&
        o.status !== 'cancelled' &&
        o.status !== 'pending',
    );
    const totalOrders = storeOrders.filter((o) => o.userId === u.id && o.status !== 'cancelled').length;
    const computedSpent = paidOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0);
    return {
      ...u,
      orders: totalOrders,
      totalSpent: computedSpent,
    };
  });
  return list.sort((a, b) => {
    const aIsAdmin = a.email.toLowerCase() === 'admints@tukibikes.com' ? 1 : 0;
    const bIsAdmin = b.email.toLowerCase() === 'admints@tukibikes.com' ? 1 : 0;
    if (aIsAdmin !== bIsAdmin) return bIsAdmin - aIsAdmin;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

function generateNextOrderNumber(): string {
  const year = new Date().getFullYear();
  let maxSeq = 0;
  for (const ord of storeOrders) {
    const match = String(ord.id).match(/^BS-\d{4}-(\d+)$/);
    if (match) {
      const seq = Number.parseInt(match[1], 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `BS-${year}-${String(maxSeq + 1).padStart(6, '0')}`;
}

function generateTransactionCode(): string {
  const year = new Date().getFullYear();
  return `TXN-${year}-${crypto.randomInt(100000, 999999)}`;
}

function parseJsonBody(rawBody: unknown): Record<string, unknown> | null {
  if (typeof rawBody !== 'string' || !rawBody.trim()) return {};
  try {
    const parsed = JSON.parse(rawBody);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isValidImageInput(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/catalog/') || url.startsWith('/images/')) return true;
  if (/^https?:\/\/.+/i.test(url)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(url)) {
    return url.length <= 2_000_000;
  }
  return false;
}

function sanitizeAdditionalImageUrls(
  raw: unknown,
  primaryImageUrl: string,
): { ok: true; urls: string[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, urls: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'Formato inválido para las imágenes adicionales del producto' };
  }
  const seen = new Set<string>([primaryImageUrl.trim()]);
  const cleaned: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (!isValidImageInput(trimmed)) {
      return {
        ok: false,
        error: 'Una de las imágenes adicionales no tiene formato o tamaño válido (PNG, JPG o WEBP máx. 2 MB)',
      };
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      cleaned.push(trimmed);
      if (cleaned.length >= 6) break;
    }
  }
  return { ok: true, urls: cleaned };
}

function hasEmailProviderConfigured(): boolean {
  return Boolean(process.env.BREVO_API_KEY?.trim() || process.env.RESEND_API_KEY?.trim());
}

type EmailSendResult =
  | { ok: true }
  | { ok: false; reason: 'missing_config' | 'provider_error' };

async function sendEmailWithCode(
  email: string,
  code: string,
  purpose: 'reset' | 'verify',
): Promise<EmailSendResult> {
  const isReset = purpose === 'reset';
  const subject = isReset
    ? 'Código de recuperación — Bike Store · TUKI BIKES'
    : 'Verifica tu correo — Bike Store · TUKI BIKES';
  const heading = isReset ? 'Recuperación de contraseña' : 'Verificación de correo';
  const bodyCopy = isReset
    ? 'Usa el siguiente código de 6 dígitos para crear tu nueva contraseña (vigencia: 30 minutos):'
    : 'Usa el siguiente código de 6 dígitos para activar tu cuenta en Bike Store (vigencia: 30 minutos):';
  const textContent = `Hola,\n\n${bodyCopy}\n\n${code}\n\nEste código vence en 30 minutos.`;
  const htmlContent = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0B0D0E; color: #F5F7F8; border-radius: 16px;">
      <p style="color: #84CC16; font-size: 12px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; margin: 0 0 8px;">BIKE STORE · TUKI BIKES</p>
      <h2 style="margin: 0 0 16px; font-size: 22px; color: #FFFFFF;">${heading}</h2>
      <p style="color: #A6ADB0; font-size: 14px; line-height: 1.5; margin: 0 0 20px;">${bodyCopy}</p>
      <div style="background: #14181A; border: 1px solid #2B3032; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 20px;">
        <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #84CC16;">${code}</span>
      </div>
      <p style="color: #687176; font-size: 12px; margin: 0;">El código vence en 30 minutos. Si no realizaste esta solicitud, ignora este mensaje.</p>
    </div>
  `;

  const brevoKey = process.env.BREVO_API_KEY?.trim();
  const brevoSender = process.env.BREVO_SENDER_EMAIL?.trim() || 'kevinse24@gmail.com';
  const brevoSenderName = process.env.BREVO_SENDER_NAME?.trim() || 'Bike Store · TUKI BIKES';
  if (brevoKey) {
    try {
      const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: brevoSenderName, email: brevoSender },
          to: [{ email }],
          subject,
          textContent,
          htmlContent,
        }),
      });
      if (brevoRes.ok) return { ok: true };
      const errDetail = await brevoRes.text().catch(() => '');
      console.error(`[Brevo] Error al enviar correo (${brevoRes.status}): ${errDetail.slice(0, 240)}`);
    } catch (err) {
      console.error('[Brevo] Error de red al conectar con Brevo API:', err instanceof Error ? err.message : 'unknown');
    }
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (apiKey) {
    const fromAddress = process.env.RESEND_FROM?.trim() || 'Bike Store <onboarding@resend.dev>';
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [email],
          subject,
          text: textContent,
          html: htmlContent,
        }),
      });
      if (response.ok) return { ok: true };
    } catch {
      return { ok: false, reason: 'provider_error' };
    }
  }

  return {
    ok: false,
    reason: brevoKey || apiKey ? 'provider_error' : 'missing_config',
  };
}

async function startServer() {
  console.log('Conectando con MySQL...');
  await comprobarConexion();
  const estadoGuardado = await cargarEstado();

  accountsByEmail.clear();
  for (const cuenta of estadoGuardado.cuentas) {
    accountsByEmail.set(cuenta.user.email.trim().toLowerCase(), cuenta);
  }
  seedAccounts();

  storeProducts = estadoGuardado.productos.length
    ? estadoGuardado.productos.map((producto) => resolveProductPricing(producto))
    : initialProducts.map((producto) => resolveProductPricing({ ...producto }));
  storeOrders = estadoGuardado.pedidos.length
    ? estadoGuardado.pedidos
    : initialOrders.map((pedido) => ({ ...pedido }));
  storeReviews = estadoGuardado.resenas;
  storeContacts = estadoGuardado.mensajes;
  cartsByUserId.clear();
  for (const [idUsuario, articulos] of estadoGuardado.carritos) cartsByUserId.set(idUsuario, articulos);
  sessionsByTokenHash.clear();
  for (const [hash, sesion] of estadoGuardado.sesiones) sessionsByTokenHash.set(hash, sesion);
  emailVerifyTokensByEmail.clear();
  for (const [email, token] of estadoGuardado.verificaciones) emailVerifyTokensByEmail.set(email, token);
  resetTokensByEmail.clear();
  for (const [email, token] of estadoGuardado.restablecimientos) resetTokensByEmail.set(email, token);

  baseDatosLista = true;
  programarGuardadoMySQL();
  await vaciarColaBaseDatos();
  console.log(`MySQL conectado. ${storeProducts.length} productos y ${accountsByEmail.size} usuarios cargados.`);

  const app = express();
  app.disable('x-powered-by');

  app.use('/api', express.text({ type: '*/*', limit: '6mb' }));

  app.get('/api/bootstrap', (req: Request, res: Response) => {
    const currentUser = getCurrentServerUser(req);
    const isAdmin = currentUser?.role === 'admin';
    const syncedProducts = getSyncedProducts();
    const visibleProducts = isAdmin
      ? syncedProducts
      : syncedProducts.filter((p) => p.active);

    const users = isAdmin ? getAllUsersList() : [];
    const syncedUser = currentUser
      ? (isAdmin
          ? users.find((u) => u.id === currentUser.id)
          : getAllUsersList().find((u) => u.id === currentUser.id)) || currentUser
      : null;

    const orders = isAdmin
      ? storeOrders
      : syncedUser
        ? storeOrders.filter((o) => o.userId === syncedUser.id)
        : [];
    const cart = syncedUser ? cartsByUserId.get(syncedUser.id) || [] : [];

    sendJson(res, 200, {
      products: visibleProducts,
      reviews: storeReviews,
      currentUser: syncedUser,
      cart,
      orders,
      users,
    });
  });

  app.get('/api/session', (req: Request, res: Response) => {
    const currentUser = getCurrentServerUser(req);
    return sendJson(res, 200, { user: currentUser });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const rememberMe = body.rememberMe !== false;

    const account = accountsByEmail.get(email);
    if (!account || !verifyPassword(password, account.passwordHash, account.passwordSalt)) {
      return sendJson(res, 401, { error: 'Correo o contraseña incorrectos' });
    }
    if (account.user.accountStatus === 'pending') {
      return sendJson(res, 403, {
        error: 'Debes verificar tu correo antes de iniciar sesión',
        needsVerification: true,
        email,
      });
    }
    if (!account.user.active || account.user.accountStatus === 'inactive') {
      return sendJson(res, 403, {
        error: 'Tu cuenta se encuentra inactiva. Contacta al administrador.',
      });
    }

    account.user = {
      ...account.user,
      lastAccessAt: new Date().toISOString().slice(0, 10),
    };
    accountsByEmail.set(email, account);
    saveAccountsToDisk();

    const sessionToken = issueSessionCookie(res, email, rememberMe);
    return sendJson(res, 200, { user: account.user, sessionToken });
  });

  app.post('/api/auth/register', async (req: Request, res: Response) => {
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const document = typeof body.document === 'string' ? body.document.replace(/\D/g, '') : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const acceptedTerms = body.acceptedTerms === true;

    if (name.length < 2) {
      return sendJson(res, 400, { error: 'El nombre debe tener al menos 2 caracteres' });
    }
    if (document.length < 5 || document.length > 20) {
      return sendJson(res, 400, { error: 'Ingresa un número de documento válido (5 a 20 dígitos)' });
    }
    if (!isValidEmail(email)) {
      return sendJson(res, 400, { error: EMAIL_FORMAT_ERROR });
    }
    if (!isValidNewPassword(password)) {
      return sendJson(res, 400, { error: PASSWORD_POLICY_ERROR });
    }
    if (!acceptedTerms) {
      return sendJson(res, 400, { error: 'Debes aceptar los términos y condiciones para registrarte' });
    }

    if (accountsByEmail.has(email)) {
      return sendJson(res, 409, { error: 'Este correo ya está registrado' });
    }
    for (const acc of accountsByEmail.values()) {
      if (acc.user.document && acc.user.document === document) {
        return sendJson(res, 409, { error: 'Este número de documento ya está registrado' });
      }
    }

    if (!hasEmailProviderConfigured()) {
      return sendJson(res, 503, {
        error:
          'El servicio de correo (Brevo) no está configurado en el servidor. Configura BREVO_API_KEY y BREVO_SENDER_EMAIL.',
      });
    }

    const { hash, salt } = hashPassword(password);
    const newUser: User = {
      id: `usr_${Date.now()}`,
      name,
      document,
      email,
      role: 'customer',
      active: true,
      accountStatus: 'pending',
      createdAt: new Date().toISOString().slice(0, 10),
      orders: 0,
      totalSpent: 0,
    };
    accountsByEmail.set(email, { user: newUser, passwordHash: hash, passwordSalt: salt });

    const code = String(crypto.randomInt(100000, 1000000));
    emailVerifyTokensByEmail.set(email, {
      codeHash: sha256Hex(code),
      expiresAt: Date.now() + VERIFY_TTL_MS,
    });
    const emailResult = await sendEmailWithCode(email, code, 'verify');
    if (!emailResult.ok) {
      accountsByEmail.delete(email);
      emailVerifyTokensByEmail.delete(email);
      return sendJson(res, emailResult.reason === 'missing_config' ? 503 : 502, {
        error:
          emailResult.reason === 'missing_config'
            ? 'El servicio de correo (Brevo) no está configurado en el servidor.'
            : 'No se pudo enviar el código de verificación con Brevo. Verifica tu BREVO_API_KEY y que el remitente esté verificado.',
      });
    }
    saveAccountsToDisk();
    saveSessionsToDisk();

    return sendJson(res, 201, {
      ok: true,
      requiresVerification: true,
      email,
      emailSent: true,
      message: 'Cuenta creada. Revisa tu correo electrónico e ingresa el código de verificación enviado.',
    });
  });

  app.post('/api/auth/verify-email', (req: Request, res: Response) => {
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const code = typeof body.code === 'string' ? body.code.trim() : '';

    const stored = emailVerifyTokensByEmail.get(email);
    if (!stored || Date.now() > stored.expiresAt || stored.codeHash !== sha256Hex(code)) {
      return sendJson(res, 400, { error: 'El código de verificación no es válido o ya venció.' });
    }

    const account = accountsByEmail.get(email);
    if (!account) {
      return sendJson(res, 404, { error: 'Cuenta no encontrada' });
    }

    account.user = { ...account.user, accountStatus: 'active', active: true };
    accountsByEmail.set(email, account);
    saveAccountsToDisk();
    emailVerifyTokensByEmail.delete(email);
    saveSessionsToDisk();

    return sendJson(res, 200, {
      ok: true,
      message: 'Correo verificado correctamente. Ya puedes iniciar sesión.',
    });
  });

  app.post('/api/auth/resend-verification', async (req: Request, res: Response) => {
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!isValidEmail(email)) return sendJson(res, 400, { error: EMAIL_FORMAT_ERROR });
    if (!checkRateLimit(`verify:${email}`)) {
      return sendJson(res, 429, { error: 'Demasiados intentos. Espera unos minutos antes de reenviar.' });
    }

    if (!hasEmailProviderConfigured()) {
      return sendJson(res, 503, {
        error:
          'El servicio de correo (Brevo) no está configurado en el servidor. Configura BREVO_API_KEY y BREVO_SENDER_EMAIL.',
      });
    }

    const account = accountsByEmail.get(email);
    if (!account || account.user.accountStatus !== 'pending') {
      return sendJson(res, 200, {
        ok: true,
        emailSent: true,
        message: 'Si la cuenta está pendiente de verificación, enviaremos un nuevo código.',
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    emailVerifyTokensByEmail.set(email, {
      codeHash: sha256Hex(code),
      expiresAt: Date.now() + VERIFY_TTL_MS,
    });
    const emailResult = await sendEmailWithCode(email, code, 'verify');
    if (!emailResult.ok) {
      emailVerifyTokensByEmail.delete(email);
      return sendJson(res, emailResult.reason === 'missing_config' ? 503 : 502, {
        error:
          'No se pudo enviar el código de verificación con Brevo. Verifica tu BREVO_API_KEY y el remitente configurado.',
      });
    }
    saveSessionsToDisk();

    return sendJson(res, 200, {
      ok: true,
      emailSent: true,
      message: 'Nuevo código de verificación enviado a tu correo.',
    });
  });

  app.post('/api/auth/google', (req: Request, res: Response) => {
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const name =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim()
        : email.split('@')[0] || 'Usuario Google';
    const uid = typeof body.uid === 'string' && body.uid.trim() ? body.uid.trim() : `${Date.now()}`;
    if (!isValidEmail(email)) {
      return sendJson(res, 400, { error: EMAIL_FORMAT_ERROR });
    }
    const existing = accountsByEmail.get(email);
    if (existing) {
      if (!existing.user.active || existing.user.accountStatus === 'inactive') {
        return sendJson(res, 403, { error: 'Cuenta desactivada' });
      }
      existing.user = {
        ...existing.user,
        accountStatus: 'active',
        lastAccessAt: new Date().toISOString().slice(0, 10),
      };
      accountsByEmail.set(email, existing);
      saveAccountsToDisk();
      const sessionToken = issueSessionCookie(res, email, true);
      return sendJson(res, 200, { user: existing.user, sessionToken });
    }

    const randomPass = hashPassword(crypto.randomBytes(24).toString('hex'));
    const googleUser: User = {
      id: `u_google_${uid}`,
      name,
      document: '',
      email,
      role: 'customer',
      active: true,
      accountStatus: 'active',
      createdAt: new Date().toISOString().slice(0, 10),
      lastAccessAt: new Date().toISOString().slice(0, 10),
      orders: 0,
      totalSpent: 0,
    };
    accountsByEmail.set(email, {
      user: googleUser,
      passwordHash: randomPass.hash,
      passwordSalt: randomPass.salt,
    });
    saveAccountsToDisk();
    const sessionToken = issueSessionCookie(res, email, true);
    return sendJson(res, 201, { user: googleUser, sessionToken });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    return sendJson(res, 200, { ok: true });
  });

  app.get('/api/admin/users', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    return sendJson(res, 200, { users: getAllUsersList() });
  });

  app.patch('/api/admin/users/:id', (req: Request, res: Response) => {
    const adminUser = requireAdmin(req, res);
    if (!adminUser) return;

    const targetId = req.params.id;
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });

    let foundEntry: [string, StoredAccount] | null = null;
    for (const [email, acc] of accountsByEmail.entries()) {
      if (acc.user.id === targetId) {
        foundEntry = [email, acc];
        break;
      }
    }
    if (!foundEntry) {
      return sendJson(res, 404, { error: 'Usuario no encontrado' });
    }
    const [email, acc] = foundEntry;

    if (acc.user.id === adminUser.id) {
      if (body.active === false) {
        return sendJson(res, 400, { error: 'No puedes desactivar tu propia cuenta' });
      }
      if (body.role && body.role !== adminUser.role) {
        return sendJson(res, 400, { error: 'No puedes cambiar el rol de tu propia cuenta' });
      }
    }

    if (
      acc.user.id === 'u1' ||
      acc.user.id === 'usr_admin_tuki' ||
      acc.user.email.toLowerCase() === 'admints@tukibikes.com'
    ) {
      return sendJson(res, 400, { error: 'No se puede modificar el administrador principal' });
    }

    const nextRole =
      body.role === 'admin' || body.role === 'customer' ? body.role : acc.user.role;
    const nextActive =
      typeof body.active === 'boolean' ? body.active : acc.user.active;
    const nextStatus = nextActive
      ? acc.user.accountStatus === 'pending' && typeof body.active !== 'boolean'
        ? 'pending'
        : 'active'
      : 'inactive';

    acc.user = {
      ...acc.user,
      role: nextRole,
      active: nextActive,
      accountStatus: nextStatus,
    };
    accountsByEmail.set(email, acc);
    saveAccountsToDisk();

    if (!nextActive) {
      revokeAllSessionsForEmail(email);
    }

    return sendJson(res, 200, { user: acc.user, users: getAllUsersList() });
  });

  app.patch('/api/profile', (req: Request, res: Response) => {
    const currentUser = requireAuth(req, res);
    if (!currentUser) return;
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const document =
      typeof body.document === 'string'
        ? body.document.replace(/\D/g, '')
        : currentUser.document;

    if (name.length < 2 || !isValidEmail(email)) {
      return sendJson(res, 400, { error: 'Datos inválidos' });
    }
    if (document && (document.length < 5 || document.length > 20)) {
      return sendJson(res, 400, { error: 'Documento debe tener entre 5 y 20 dígitos' });
    }

    const oldEmail = currentUser.email.toLowerCase();
    if (email !== oldEmail && accountsByEmail.has(email)) {
      return sendJson(res, 409, { error: 'Correo electrónico ya está en uso' });
    }
    if (document) {
      for (const acc of accountsByEmail.values()) {
        if (acc.user.id !== currentUser.id && acc.user.document === document) {
          return sendJson(res, 409, { error: 'El número de documento ya está en uso' });
        }
      }
    }

    const acc = accountsByEmail.get(oldEmail);
    if (!acc) return sendJson(res, 404, { error: 'Usuario no encontrado' });

    accountsByEmail.delete(oldEmail);
    acc.user = { ...acc.user, name, email, document };
    accountsByEmail.set(email, acc);
    saveAccountsToDisk();

    if (email !== oldEmail) {
      revokeAllSessionsForEmail(oldEmail);
    }
    const sessionToken = issueSessionCookie(res, email, true);
    return sendJson(res, 200, {
      user: acc.user,
      users: currentUser.role === 'admin' ? getAllUsersList() : [],
      sessionToken,
    });
  });

  app.post('/api/profile/password', (req: Request, res: Response) => {
    const currentUser = requireAuth(req, res);
    if (!currentUser) return;
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!isValidNewPassword(newPassword)) {
      return sendJson(res, 400, { error: PASSWORD_POLICY_ERROR });
    }
    const email = currentUser.email.toLowerCase();
    const acc = accountsByEmail.get(email);
    if (!acc || !verifyPassword(currentPassword, acc.passwordHash, acc.passwordSalt)) {
      return sendJson(res, 400, { error: 'La contraseña actual es incorrecta' });
    }
    const { hash, salt } = hashPassword(newPassword);
    acc.passwordHash = hash;
    acc.passwordSalt = salt;
    accountsByEmail.set(email, acc);
    saveAccountsToDisk();

    // Invalidate other sessions and issue fresh session for current user
    revokeAllSessionsForEmail(email);
    const sessionToken = issueSessionCookie(res, email, true);
    return sendJson(res, 200, { ok: true, sessionToken });
  });

  app.post('/api/auth/password-reset/request', async (req: Request, res: Response) => {
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!isValidEmail(email)) {
      return sendJson(res, 400, { error: EMAIL_FORMAT_ERROR });
    }

    if (!checkRateLimit(`reset:${email}`)) {
      return sendJson(res, 429, {
        error: 'Has realizado demasiadas solicitudes. Intenta nuevamente en unos minutos.',
      });
    }

    if (!hasEmailProviderConfigured()) {
      return sendJson(res, 503, {
        error:
          'El servicio de correo (Brevo) no está configurado en el servidor. Configura BREVO_API_KEY y BREVO_SENDER_EMAIL.',
      });
    }

    const publicMessage =
      'Si la cuenta existe, enviaremos instrucciones con un código de verificación válido por 30 minutos a tu correo.';

    const account = accountsByEmail.get(email);
    if (!account || !account.user.active || account.user.accountStatus === 'inactive') {
      // Never create accounts or reveal whether email exists
      return sendJson(res, 200, {
        ok: true,
        emailSent: true,
        message: publicMessage,
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    resetTokensByEmail.set(email, {
      codeHash: sha256Hex(code),
      expiresAt: Date.now() + RESET_TTL_MS,
    });

    const emailResult = await sendEmailWithCode(email, code, 'reset');
    if (!emailResult.ok) {
      resetTokensByEmail.delete(email);
      return sendJson(res, emailResult.reason === 'missing_config' ? 503 : 502, {
        error:
          'No se pudo enviar el correo de recuperación con Brevo. Verifica tu BREVO_API_KEY y que el remitente esté verificado en Brevo.',
      });
    }
    saveSessionsToDisk();

    return sendJson(res, 200, {
      ok: true,
      emailSent: true,
      message: publicMessage,
    });
  });

  app.post('/api/auth/password-reset/confirm', (req: Request, res: Response) => {
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const code =
      typeof body.code === 'string'
        ? body.code.trim()
        : typeof body.token === 'string'
          ? body.token.trim()
          : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!isValidNewPassword(password)) {
      return sendJson(res, 400, { error: PASSWORD_POLICY_ERROR });
    }

    const stored = resetTokensByEmail.get(email);
    if (!stored || Date.now() > stored.expiresAt || stored.codeHash !== sha256Hex(code)) {
      return sendJson(res, 400, {
        error: 'El código de verificación no es válido o ya venció. Solicita uno nuevo.',
      });
    }

    const account = accountsByEmail.get(email);
    if (!account || !account.user.active || account.user.accountStatus === 'inactive') {
      return sendJson(res, 400, { error: 'El código de verificación no es válido o ya venció.' });
    }

    const { hash, salt } = hashPassword(password);
    account.passwordHash = hash;
    account.passwordSalt = salt;
    accountsByEmail.set(email, account);
    saveAccountsToDisk();

    resetTokensByEmail.delete(email);
    saveSessionsToDisk();
    revokeAllSessionsForEmail(email);

    return sendJson(res, 200, {
      ok: true,
      message: 'Contraseña actualizada correctamente. Tus sesiones activas han sido cerradas.',
    });
  });

  app.get('/api/catalog', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const list = getSyncedProducts().filter((p) => {
      if (!p.active) return false;
      if (category && p.category !== category) return false;
      if (q) {
        const hay = `${p.name} ${p.brand} ${p.description} ${p.material}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
    sendJson(res, 200, { products: list });
  });

  app.get('/api/cart', (req: Request, res: Response) => {
    const currentUser = requireAuth(req, res);
    if (!currentUser) return;
    return sendJson(res, 200, { items: cartsByUserId.get(currentUser.id) || [] });
  });

  app.post('/api/cart', (req: Request, res: Response) => {
    const currentUser = requireAuth(req, res);
    if (!currentUser) return;
    const body = parseJsonBody(req.body);
    const productId = typeof body?.productId === 'string' ? body.productId.trim() : '';
    const quantity = Number(body?.quantity);
    const prod = getSyncedProducts().find((p) => p.id === productId && p.active);
    if (!prod || prod.stock <= 0) {
      return sendJson(res, 409, { error: 'Este producto no está disponible' });
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      return sendJson(res, 400, { error: 'Cantidad inválida' });
    }
    if (quantity > prod.stock || quantity > 20) {
      return sendJson(res, 409, { error: `Solo hay ${prod.stock} unidades disponibles` });
    }

    const current = cartsByUserId.get(currentUser.id) || [];
    const exists = current.some((i) => i.product.id === productId);
    const next = exists
      ? current.map((i) =>
          i.product.id === productId
            ? { product: prod, quantity, savedUnitPrice: prod.price }
            : i,
        )
      : [...current, { product: prod, quantity, savedUnitPrice: prod.price }];
    cartsByUserId.set(currentUser.id, next);
    saveStoreToDisk();
    return sendJson(res, 200, { ok: true, items: next });
  });

  app.delete('/api/cart/:productId', (req: Request, res: Response) => {
    const currentUser = requireAuth(req, res);
    if (!currentUser) return;
    const productId = req.params.productId;
    const current = cartsByUserId.get(currentUser.id) || [];
    cartsByUserId.set(
      currentUser.id,
      current.filter((i) => i.product.id !== productId),
    );
    saveStoreToDisk();
    return sendJson(res, 200, { ok: true });
  });

  app.get('/api/orders', (req: Request, res: Response) => {
    const currentUser = requireAuth(req, res);
    if (!currentUser) return;
    const orders =
      currentUser.role === 'admin'
        ? storeOrders
        : storeOrders.filter((o) => o.userId === currentUser.id);
    return sendJson(res, 200, { orders });
  });

  app.post('/api/orders', (req: Request, res: Response) => {
    const currentUser = requireAuth(req, res);
    if (!currentUser) return;
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });

    const mode = body.mode === 'pending' ? 'pending' : 'pay';
    if (mode === 'pay' && body.simulatedResult === 'declined') {
      return sendJson(res, 402, {
        error: 'Pago rechazado. Verifica los datos del método de pago e inténtalo nuevamente.',
      });
    }

    const shippingRaw =
      body.shipping && typeof body.shipping === 'object' && !Array.isArray(body.shipping)
        ? (body.shipping as Record<string, unknown>)
        : {};
    const shipping: OrderShipping = {
      name: typeof shippingRaw.name === 'string' ? shippingRaw.name.trim() : currentUser.name,
      email: typeof shippingRaw.email === 'string' ? shippingRaw.email.trim() : currentUser.email,
      phone: typeof shippingRaw.phone === 'string' ? shippingRaw.phone.trim() : '',
      city: typeof shippingRaw.city === 'string' ? shippingRaw.city.trim() : '',
      neighborhood:
        typeof shippingRaw.neighborhood === 'string' ? shippingRaw.neighborhood.trim() : '',
      address: typeof shippingRaw.address === 'string' ? shippingRaw.address.trim() : '',
      notes: typeof shippingRaw.notes === 'string' ? shippingRaw.notes.trim() : '',
    };

    if (!shipping.name || !shipping.phone || !shipping.city || !shipping.address) {
      return sendJson(res, 400, { error: 'Completa los campos obligatorios de envío (nombre, teléfono, ciudad y dirección).' });
    }

    const syncedProducts = getSyncedProducts();
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const orderItems: { productId?: string; name: string; quantity: number; price: number }[] = [];
    let subtotal = 0;

    if (rawItems.length > 0) {
      for (const item of rawItems) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const pid = typeof rec.productId === 'string' ? rec.productId.trim() : '';
        const qty = Math.trunc(Number(rec.quantity) || 0);
        if (qty < 1) {
          return sendJson(res, 400, { error: 'Cantidad inválida en el pedido' });
        }
        const prod = syncedProducts.find((p) => p.id === pid);
        if (!prod || !prod.active) {
          return sendJson(res, 409, { error: 'Uno de los productos ya no está disponible' });
        }
        if (prod.stock < qty) {
          return sendJson(res, 409, { error: `Solo hay ${prod.stock} unidades disponibles de ${prod.name}` });
        }
        subtotal += prod.price * qty;
        orderItems.push({ productId: prod.id, name: prod.name, quantity: qty, price: prod.price });
      }
    } else {
      const userCart = cartsByUserId.get(currentUser.id) || [];
      if (!userCart.length) return sendJson(res, 400, { error: 'Tu carrito está vacío' });
      for (const item of userCart) {
        const prod = syncedProducts.find((p) => p.id === item.product.id);
        if (!prod || !prod.active || prod.stock < item.quantity) {
          return sendJson(res, 409, { error: `Stock insuficiente para ${item.product.name}` });
        }
        subtotal += prod.price * item.quantity;
        orderItems.push({
          productId: prod.id,
          name: prod.name,
          quantity: item.quantity,
          price: prod.price,
        });
      }
    }

    if (!orderItems.length) {
      return sendJson(res, 400, { error: 'Tu carrito está vacío' });
    }

    const shippingCost = 0;
    const total = subtotal + shippingCost;
    const isPaid = mode === 'pay';

    // Reserve stock for both pending and paid orders; only increment sold when paid
    storeProducts = storeProducts.map((p) => {
      const match = orderItems.find((i) => i.productId === p.id);
      if (!match) return p;
      return {
        ...p,
        stock: Math.max(0, p.stock - match.quantity),
        sold: isPaid ? p.sold + match.quantity : p.sold,
      };
    });

    const allowedMethods = new Set(['TARJETA', 'PSE', 'TRANSFERENCIA']);
    const rawMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod.trim().toUpperCase() : 'TARJETA';
    const paymentMethod = allowedMethods.has(rawMethod) ? rawMethod : 'TARJETA';

    const nowIso = new Date().toISOString();
    const newOrder: Order = {
      id: generateNextOrderNumber(),
      userId: currentUser.id,
      userName: currentUser.name,
      items: orderItems,
      subtotal,
      shippingCost,
      total,
      status: isPaid ? 'confirmed' : 'pending',
      date: nowIso.slice(0, 10),
      createdAt: nowIso,
      paymentMethod,
      paymentStatus: isPaid ? 'Aprobado' : 'Pendiente',
      ...(isPaid ? { transactionCode: generateTransactionCode(), paidAt: nowIso } : {}),
      shipping,
    };

    storeOrders = [newOrder, ...storeOrders];
    cartsByUserId.delete(currentUser.id);
    saveStoreToDisk();

    return sendJson(res, 201, {
      order: newOrder,
      products: getSyncedProducts(),
      orders:
        currentUser.role === 'admin'
          ? storeOrders
          : storeOrders.filter((o) => o.userId === currentUser.id),
      users: currentUser.role === 'admin' ? getAllUsersList() : [],
    });
  });

  app.post('/api/orders/:id/pay', (req: Request, res: Response) => {
    const currentUser = requireAuth(req, res);
    if (!currentUser) return;
    const orderId = req.params.id;
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });

    const existing = storeOrders.find((o) => o.id === orderId);
    if (!existing) return sendJson(res, 404, { error: 'Pedido no encontrado' });
    if (existing.userId !== currentUser.id && currentUser.role !== 'admin') {
      return sendJson(res, 403, { error: 'No tienes permisos sobre este pedido' });
    }
    if (existing.status === 'cancelled') {
      return sendJson(res, 409, { error: 'Este pedido fue cancelado y no se puede pagar' });
    }
    if (existing.status !== 'pending') {
      return sendJson(res, 409, { error: 'Este pedido ya se encuentra pagado' });
    }

    if (body.simulatedResult === 'declined') {
      return sendJson(res, 402, {
        error: 'Pago rechazado. Verifica los datos de pago e inténtalo nuevamente.',
      });
    }

    const allowedMethods = new Set(['TARJETA', 'PSE', 'TRANSFERENCIA']);
    const rawMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod.trim().toUpperCase() : existing.paymentMethod;
    const paymentMethod = allowedMethods.has(rawMethod) ? rawMethod : 'TARJETA';
    const nowIso = new Date().toISOString();

    const updatedOrder: Order = {
      ...existing,
      status: 'confirmed',
      paymentMethod,
      paymentStatus: 'Aprobado',
      transactionCode: generateTransactionCode(),
      paidAt: nowIso,
    };

    storeProducts = storeProducts.map((p) => {
      const match = existing.items.find((i) => i.productId === p.id || i.name === p.name);
      if (!match) return p;
      return { ...p, sold: p.sold + match.quantity };
    });
    storeOrders = storeOrders.map((o) => (o.id === orderId ? updatedOrder : o));
    saveStoreToDisk();

    return sendJson(res, 200, {
      order: updatedOrder,
      products: getSyncedProducts(),
      orders:
        currentUser.role === 'admin'
          ? storeOrders
          : storeOrders.filter((o) => o.userId === currentUser.id),
    });
  });

  app.post('/api/orders/:id/cancel', (req: Request, res: Response) => {
    const currentUser = requireAuth(req, res);
    if (!currentUser) return;
    const orderId = req.params.id;
    const existing = storeOrders.find((o) => o.id === orderId);
    if (!existing) return sendJson(res, 404, { error: 'Pedido no encontrado' });
    if (existing.userId !== currentUser.id && currentUser.role !== 'admin') {
      return sendJson(res, 403, { error: 'No tienes permisos para cancelar este pedido' });
    }
    if (existing.status !== 'pending') {
      return sendJson(res, 409, {
        error: 'Solo puedes cancelar pedidos que se encuentran pendientes de pago.',
      });
    }

    // Restore reserved stock when pending order is cancelled
    storeProducts = storeProducts.map((p) => {
      const match = existing.items.find((i) => i.productId === p.id || i.name === p.name);
      if (!match) return p;
      return { ...p, stock: p.stock + match.quantity };
    });

    const cancelledOrder: Order = {
      ...existing,
      status: 'cancelled',
    };
    storeOrders = storeOrders.map((o) => (o.id === orderId ? cancelledOrder : o));
    saveStoreToDisk();

    return sendJson(res, 200, {
      ok: true,
      order: cancelledOrder,
      products: getSyncedProducts(),
      orders:
        currentUser.role === 'admin'
          ? storeOrders
          : storeOrders.filter((o) => o.userId === currentUser.id),
    });
  });

  app.get('/api/admin/orders', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    return sendJson(res, 200, { orders: storeOrders });
  });

  app.patch('/api/admin/orders/:id', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const orderId = req.params.id;
    const body = parseJsonBody(req.body);
    const status = typeof body?.status === 'string' ? (body.status as OrderStatus) : null;
    if (!status || !['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'].includes(status)) {
      return sendJson(res, 400, { error: 'Estado inválido' });
    }

    const existing = storeOrders.find((o) => o.id === orderId);
    if (!existing) return sendJson(res, 404, { error: 'Pedido no encontrado' });

    if (status === 'cancelled' && existing.status !== 'cancelled') {
      storeProducts = storeProducts.map((p) => {
        const match = existing.items.find((i) => i.productId === p.id || i.name === p.name);
        if (!match) return p;
        return {
          ...p,
          stock: p.stock + match.quantity,
          sold: existing.status !== 'pending' ? Math.max(0, p.sold - match.quantity) : p.sold,
        };
      });
    }

    storeOrders = storeOrders.map((o) =>
      o.id === orderId
        ? {
            ...o,
            status,
            paymentStatus:
              status === 'confirmed' || status === 'shipped' || status === 'delivered'
                ? 'Aprobado'
                : o.paymentStatus,
          }
        : o,
    );
    saveStoreToDisk();

    return sendJson(res, 200, {
      ok: true,
      products: getSyncedProducts(),
      orders: storeOrders,
      users: getAllUsersList(),
    });
  });

  app.get('/api/admin/products', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    return sendJson(res, 200, { products: getSyncedProducts() });
  });

  app.post('/api/admin/products', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const brand = typeof body.brand === 'string' ? body.brand.trim() : '';
    const category = (typeof body.category === 'string' && body.category.trim()
      ? body.category.trim()
      : 'Mountain') as Category;
    const price = Math.round(Number(body.price) || 0);
    const stock = Number(body.stock);
    const stockMinimo = body.stockMinimo !== undefined ? Number(body.stockMinimo) : 5;
    const material = typeof body.material === 'string' ? body.material.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const imageUrl =
      typeof body.imageUrl === 'string' && body.imageUrl.trim()
        ? body.imageUrl.trim()
        : DEFAULT_PRODUCT_IMAGE;

    if (!name || !brand || !description || !material || price <= 0) {
      return sendJson(res, 400, { error: 'Todos los campos obligatorios deben completarse con valores válidos' });
    }
    if (!Number.isInteger(stock) || stock < 0) {
      return sendJson(res, 400, { error: 'El stock debe ser un número entero igual o mayor a 0' });
    }
    if (!Number.isInteger(stockMinimo) || stockMinimo < 0) {
      return sendJson(res, 400, { error: 'El stock mínimo debe ser un número entero igual o mayor a 0' });
    }
    if (!isValidImageInput(imageUrl)) {
      return sendJson(res, 400, { error: 'Formato o tamaño de imagen no válido (PNG, JPG o WEBP máx. 2 MB)' });
    }
    const extraImagesRes = sanitizeAdditionalImageUrls(body.additionalImageUrls, imageUrl);
    if (!extraImagesRes.ok) {
      return sendJson(res, 400, { error: extraImagesRes.error });
    }
    if (storeProducts.some((p) => p.name.trim().toLowerCase() === name.toLowerCase())) {
      return sendJson(res, 409, { error: 'Este producto ya está registrado' });
    }

    const nowDate = new Date().toISOString().slice(0, 10);
    const baseProd: Product = {
      id: `p_${Date.now()}`,
      name,
      brand,
      category,
      price,
      normalPrice: price,
      description,
      material,
      imageUrl,
      additionalImageUrls: extraImagesRes.urls,
      stock,
      stockMinimo,
      specs:
        body.specs && typeof body.specs === 'object' && !Array.isArray(body.specs)
          ? (body.specs as Record<string, string>)
          : { Material: material },
      active: body.active !== false,
      sold: 0,
      rating: 5.0,
      reviews: 0,
      createdAt: nowDate,
      updatedAt: nowDate,
    };

    const newProd = resolveProductPricing(baseProd);
    storeProducts = [newProd, ...storeProducts];
    saveStoreToDisk();
    return sendJson(res, 201, {
      ok: true,
      product: newProd,
      products: getSyncedProducts(),
    });
  });

  app.patch('/api/admin/products/:id', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const pid = req.params.id;
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });

    const existing = storeProducts.find((p) => p.id === pid);
    if (!existing) return sendJson(res, 404, { error: 'Producto no encontrado' });

    if (typeof body.strictActiveTarget === 'boolean' && body.strictActiveTarget === existing.active) {
      return sendJson(res, 409, {
        error: existing.active ? 'El producto ya está activo' : 'El producto ya está inactivo',
      });
    }

    const nextName =
      typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name;
    if (
      nextName.toLowerCase() !== existing.name.toLowerCase() &&
      storeProducts.some((p) => p.id !== pid && p.name.trim().toLowerCase() === nextName.toLowerCase())
    ) {
      return sendJson(res, 409, { error: 'Ya existe otro producto con ese nombre' });
    }

    const nextActive = typeof body.active === 'boolean' ? body.active : existing.active;
    const nextNormalPrice =
      typeof body.normalPrice === 'number' && Number.isFinite(body.normalPrice) && body.normalPrice > 0
        ? Math.round(body.normalPrice)
        : typeof body.price === 'number' && Number.isFinite(body.price) && body.price > 0 && !body.promoType && !existing.promoType
          ? Math.round(body.price)
          : existing.normalPrice ?? existing.originalPrice ?? existing.price;

    if (
      typeof body.price === 'number' &&
      Number.isFinite(body.price) &&
      body.price <= 0
    ) {
      return sendJson(res, 400, { error: 'El precio debe ser mayor a cero' });
    }

    const nextImageUrl =
      typeof body.imageUrl === 'string' && body.imageUrl.trim()
        ? body.imageUrl.trim()
        : existing.imageUrl;
    if (!isValidImageInput(nextImageUrl)) {
      return sendJson(res, 400, { error: 'Formato o tamaño de imagen no válido' });
    }
    let nextAdditionalImageUrls = existing.additionalImageUrls;
    if ('additionalImageUrls' in body) {
      const extraImagesRes = sanitizeAdditionalImageUrls(body.additionalImageUrls, nextImageUrl);
      if (!extraImagesRes.ok) {
        return sendJson(res, 400, { error: extraImagesRes.error });
      }
      nextAdditionalImageUrls = extraImagesRes.urls;
    } else if (Array.isArray(nextAdditionalImageUrls)) {
      nextAdditionalImageUrls = nextAdditionalImageUrls.filter((u) => u !== nextImageUrl);
    }

    const nextStock =
      body.stock !== undefined
        ? Number(body.stock)
        : existing.stock;
    if (!Number.isInteger(nextStock) || nextStock < 0) {
      return sendJson(res, 400, { error: 'El stock debe ser un entero igual o mayor a 0' });
    }

    const nextStockMinimo =
      body.stockMinimo !== undefined
        ? Number(body.stockMinimo)
        : existing.stockMinimo ?? 5;
    if (!Number.isInteger(nextStockMinimo) || nextStockMinimo < 0) {
      return sendJson(res, 400, { error: 'El stock mínimo debe ser un entero igual o mayor a 0' });
    }

    // Promotion validation (HU14)
    let promoType: PromoType | null | undefined = existing.promoType;
    let discountPercent = existing.discountPercent;
    let specialPrice = existing.specialPrice;
    let promoStartDate = existing.promoStartDate;
    let promoEndDate = existing.promoEndDate;

    if ('promoType' in body) {
      if (body.promoType === null || body.promoType === '') {
        promoType = null;
        discountPercent = undefined;
        specialPrice = undefined;
        promoStartDate = undefined;
        promoEndDate = undefined;
      } else if (body.promoType === 'percentage' || body.promoType === 'special_price') {
        if (!nextActive) {
          return sendJson(res, 400, { error: 'Solo se pueden aplicar promociones a productos activos' });
        }
        promoType = body.promoType;
        promoStartDate = typeof body.promoStartDate === 'string' ? body.promoStartDate.trim() : '';
        promoEndDate = typeof body.promoEndDate === 'string' ? body.promoEndDate.trim() : '';
        if (!promoStartDate || !promoEndDate || promoEndDate < promoStartDate) {
          return sendJson(res, 400, { error: 'Las fechas de la promoción son obligatorias y la fecha fin no puede ser menor a la inicial' });
        }
        if (promoType === 'percentage') {
          const pct = Number(body.discountPercent);
          if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) {
            return sendJson(res, 400, { error: 'El porcentaje de descuento debe estar entre 1% y 99%' });
          }
          discountPercent = Math.round(pct);
          specialPrice = undefined;
        } else {
          const sp = Number(body.specialPrice);
          if (!Number.isFinite(sp) || sp <= 0 || sp >= nextNormalPrice) {
            return sendJson(res, 400, { error: 'El precio especial debe ser mayor a 0 y menor al precio normal' });
          }
          specialPrice = Math.round(sp);
          discountPercent = undefined;
        }
      }
    } else if (promoType === 'special_price' && specialPrice && nextNormalPrice <= specialPrice) {
      return sendJson(res, 400, {
        error: 'El precio normal debe seguir siendo mayor al precio promocional activo',
      });
    }

    const updatedRaw: Product = {
      ...existing,
      name: nextName,
      brand: typeof body.brand === 'string' && body.brand.trim() ? body.brand.trim() : existing.brand,
      category:
        typeof body.category === 'string' && body.category.trim()
          ? (body.category.trim() as Category)
          : existing.category,
      price: nextNormalPrice,
      normalPrice: nextNormalPrice,
      promoType,
      discountPercent,
      specialPrice,
      promoStartDate,
      promoEndDate,
      description:
        typeof body.description === 'string' ? body.description.trim() : existing.description,
      material: typeof body.material === 'string' ? body.material.trim() : existing.material,
      imageUrl: nextImageUrl,
      additionalImageUrls: nextAdditionalImageUrls,
      stock: nextStock,
      stockMinimo: nextStockMinimo,
      active: nextActive,
      specs:
        body.specs && typeof body.specs === 'object' && !Array.isArray(body.specs)
          ? (body.specs as Record<string, string>)
          : existing.specs,
      updatedAt: new Date().toISOString().slice(0, 10),
    };

    const updated = resolveProductPricing(updatedRaw);
    storeProducts = storeProducts.map((p) => (p.id === pid ? updated : p));
    saveStoreToDisk();
    return sendJson(res, 200, {
      ok: true,
      product: updated,
      products: getSyncedProducts(),
    });
  });

  app.post('/api/products/:id/reviews', (req: Request, res: Response) => {
    const currentUser = requireAuth(req, res);
    if (!currentUser) return;
    const pid = String(req.params.id || '');
    const body = parseJsonBody(req.body);
    const rating = Number(body?.rating);
    const comment = typeof body?.comment === 'string' ? body.comment.trim() : '';
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !comment) {
      return sendJson(res, 400, { error: 'Reseña inválida' });
    }
    const prod = storeProducts.find((p) => p.id === pid);
    if (!prod) return sendJson(res, 404, { error: 'Producto no encontrado' });

    const newRev: ProductReview = {
      id: `rev_${Date.now()}`,
      productId: pid,
      userId: currentUser.id,
      userName: currentUser.name,
      rating,
      comment,
      media: [],
      createdAt: new Date().toISOString().slice(0, 10),
    };
    storeReviews = [
      newRev,
      ...storeReviews.filter((r) => !(r.productId === pid && r.userId === currentUser.id)),
    ];
    const prodRevs = storeReviews.filter((r) => r.productId === pid);
    const avg =
      Math.round(
        (prodRevs.reduce((s, r) => s + r.rating, 0) / Math.max(1, prodRevs.length)) * 10,
      ) / 10;
    storeProducts = storeProducts.map((p) =>
      p.id === pid ? { ...p, rating: avg, reviews: prodRevs.length } : p,
    );
    saveStoreToDisk();
    return sendJson(res, 201, {
      id: newRev.id,
      review: newRev,
      reviews: storeReviews,
      products: getSyncedProducts(),
    });
  });

  app.post('/api/contact', (req: Request, res: Response) => {
    const body = parseJsonBody(req.body);
    if (!body) return sendJson(res, 400, { error: 'JSON inválido' });
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (name.length < 2) {
      return sendJson(res, 400, { error: 'Ingresa tu nombre (mínimo 2 caracteres)' });
    }
    if (!isValidEmail(email)) {
      return sendJson(res, 400, { error: 'Correo electrónico no válido' });
    }
    if (message.length < 10 || message.length > 1000) {
      return sendJson(res, 400, { error: 'El mensaje debe tener entre 10 y 1000 caracteres' });
    }

    const msg: ContactMessage = {
      id: `msg_${Date.now()}`,
      name,
      email,
      message,
      createdAt: new Date().toISOString(),
    };
    storeContacts = [msg, ...storeContacts].slice(0, 200);
    saveStoreToDisk();
    return sendJson(res, 201, {
      ok: true,
      message: 'Mensaje enviado correctamente',
    });
  });

  app.get('/api/admin/contact', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    return sendJson(res, 200, { contacts: storeContacts });
  });

  app.all('/api/{*splat}', (_req: Request, res: Response) => {
    sendJson(res, 404, {
      error: 'Ruta no disponible en el servidor.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: path.join(__dirname, '..', 'frontend'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, '..', 'frontend', 'dist');
    app.use(express.static(distPath));
    app.get('{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Bike Store · TUKI BIKES server listening on http://${HOST}:${PORT}`);
  });
}

void startServer().catch((error: unknown) => {
  console.error('No se pudo iniciar TUKI BIKES:', error);
  console.error('Comprueba que MySQL esté encendido, que hayas ejecutado TUKI_BIKES_MYSQL_ES.sql y que backend/.env tenga DB_HOST, DB_USER, DB_PASSWORD y DB_NAME correctos.');
  process.exitCode = 1;
});
```[cite: 10]

Guárdalo y avísame cuando estés listo para pasar al **Paso 3 (`backend/src/services/passwordReset.service.ts`)**[cite: 10].
