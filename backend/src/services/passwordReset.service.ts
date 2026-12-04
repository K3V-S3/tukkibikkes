import { isValidNewPassword, PASSWORD_POLICY_ERROR } from '../../../frontend/src/utils/passwordPolicy';
import { isValidEmail } from '../../../frontend/src/utils/emailValidation';

interface D1Statement {
  bind(...args: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

interface D1Database {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<unknown>;
}

export interface PasswordResetEnv {
  DB: D1Database;
  APP_PUBLIC_URL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
}

export interface PasswordResetContext {
  waitUntil(promise: Promise<unknown>): void;
}

let schemaReadyPromise: Promise<void> | null = null;

export async function ensureEmailVerificationSchema(db: D1Database): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      try {
        const info = await db.prepare('PRAGMA table_info(users)').all<{ name?: string }>();
        const cols = new Set((info?.results || []).map((c) => String(c?.name || '')));
        if (!cols.has('document')) {
          await db.prepare('ALTER TABLE users ADD COLUMN document TEXT').run();
        }
        if (!cols.has('account_status')) {
          await db
            .prepare("ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'")
            .run();
        }
        await db
          .prepare(
            'CREATE TABLE IF NOT EXISTS email_verification_tokens (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL, used_at TEXT, claim_id TEXT UNIQUE, created_at TEXT NOT NULL)',
          )
          .run();
        await db
          .prepare(
            'CREATE INDEX IF NOT EXISTS idx_email_verification_user_created ON email_verification_tokens(user_id, created_at DESC)',
          )
          .run();
        await db
          .prepare(
            'CREATE INDEX IF NOT EXISTS idx_email_verification_expiry ON email_verification_tokens(expires_at)',
          )
          .run();
        const migTable = await db
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='d1_migrations'")
          .first<{ name?: string }>();
        if (migTable?.name) {
          await db
            .prepare("INSERT OR IGNORE INTO d1_migrations(name) VALUES('0005_email_verification.sql')")
            .run();
        }
      } catch (err) {
        schemaReadyPromise = null;
        throw err;
      }
    })();
  }
  return schemaReadyPromise;
}

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};
const GENERIC_REQUEST = {
  ok: true,
  emailSent: true,
  message:
    'Si existe una cuenta con ese correo, recibirás un código de verificación de 6 dígitos para restablecer tu contraseña.',
};
const RESET_ERROR = 'El código de verificación no es válido o ya venció. Solicita uno nuevo.';
const utf8 = new TextEncoder();
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_LIMIT_IP = 30;
const RATE_LIMIT_EMAIL = 10;
const RATE_LIMIT_CONFIRM_IP = 30;
const PASSWORD_ITERATIONS = 100_000;

function json(body: unknown, status = 200, extra: HeadersInit = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...extra },
  });
}

function fail(message: string, status = 400) {
  return json({ error: message }, status);
}

function validEmail(value: unknown): value is string {
  return typeof value === 'string' && isValidEmail(value);
}

function generateSixDigitCode() {
  const randomValue = crypto.getRandomValues(new Uint32Array(1))[0];
  return String(100000 + (randomValue % 900000));
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', utf8.encode(value));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function rateLimit(
  db: D1Database,
  key: string,
  maximum: number,
  windowMs = RATE_WINDOW_MS,
) {
  try {
    const bucket = `${key}:${Math.floor(Date.now() / windowMs)}`;
    const result = await db
      .prepare(
        'INSERT INTO rate_limits(bucket,count,reset_at) VALUES(?,?,?) ON CONFLICT(bucket) DO UPDATE SET count=rate_limits.count+1,reset_at=excluded.reset_at WHERE rate_limits.count<?',
      )
      .bind(bucket, 1, Date.now() + windowMs, maximum)
      .run();
    return Number(result?.meta?.changes) === 1;
  } catch {
    return true;
  }
}

function passwordCookieExpired() {
  return 'tuki_session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax';
}

async function passwordHash(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw',
    utf8.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PASSWORD_ITERATIONS,
      hash: 'SHA-256',
    },
    key,
    256,
  );
  const hash = [...new Uint8Array(bits)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return {
    hash,
    salt: btoa(String.fromCharCode(...salt)),
    iterations: PASSWORD_ITERATIONS,
  };
}

type EmailPurpose = 'reset' | 'verify';

function buildEmailHtml(code: string, purpose: EmailPurpose = 'reset') {
  const isVerify = purpose === 'verify';
  const heading = isVerify ? 'Verifica tu correo electrónico' : 'Recuperación de contraseña';
  const intro = isVerify
    ? 'Usa el siguiente código de verificación de 6 dígitos para activar tu cuenta en TUKI BIKES:'
    : 'Usa el siguiente código de verificación de 6 dígitos para crear tu nueva contraseña:';
  const footer = isVerify
    ? 'El código vence en 30 minutos. Si no creaste una cuenta en TUKI BIKES, ignora este mensaje.'
    : 'El código vence en 15 minutos. Si no solicitaste restablecer tu contraseña, ignora este mensaje.';

  return `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0B0D0E; color: #F5F7F8; border-radius: 16px;">
      <p style="color: #84CC16; font-size: 12px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; margin: 0 0 8px;">TUKI BIKES</p>
      <h2 style="margin: 0 0 16px; font-size: 22px; color: #FFFFFF;">${heading}</h2>
      <p style="color: #A6ADB0; font-size: 14px; line-height: 1.5; margin: 0 0 20px;">
        ${intro}
      </p>
      <div style="background: #14181A; border: 1px solid #2B3032; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 20px;">
        <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #84CC16;">${code}</span>
      </div>
      <p style="color: #687176; font-size: 12px; margin: 0;">
        ${footer}
      </p>
    </div>
  `;
}

type DeliveryResult =
  | { ok: true }
  | { ok: false; reason: 'missing_config' | 'provider_error' };

async function deliverVerificationCodeEmail(
  env: PasswordResetEnv,
  email: string,
  code: string,
  fetcher: typeof fetch,
  purpose: EmailPurpose = 'reset',
): Promise<DeliveryResult> {
  const isVerify = purpose === 'verify';
  const subject = isVerify
    ? 'Verifica tu cuenta — TUKI BIKES'
    : 'Código de verificación — TUKI BIKES';
  const textContent = isVerify
    ? `Hola,\n\nTu código de verificación para activar tu cuenta en TUKI BIKES es:\n\n${code}\n\nEste código vence en 30 minutos. Si no creaste esta cuenta, puedes ignorar este correo.`
    : `Hola,\n\nTu código de verificación para restablecer tu contraseña en TUKI BIKES es:\n\n${code}\n\nEste código vence en 15 minutos. Si no solicitaste este cambio, puedes ignorar este correo.`;
  const htmlContent = buildEmailHtml(code, purpose);

  const brevoKey = env.BREVO_API_KEY?.trim();
  const brevoSender = env.BREVO_SENDER_EMAIL?.trim() || 'kevinse24@gmail.com';
  const brevoSenderName = env.BREVO_SENDER_NAME?.trim() || 'TUKI BIKES';
  if (brevoKey) {
    try {
      const brevoRes = await fetcher('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'content-type': 'application/json',
          accept: 'application/json',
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
      console.error('[Brevo] Error de red:', err instanceof Error ? err.message : 'unknown');
    }
  }

  const resendKey = env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const fromAddress =
      env.RESEND_FROM?.trim() || 'TUKI BIKES <onboarding@resend.dev>';
    try {
      const result = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${resendKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [email],
          subject,
          text: textContent,
          html: htmlContent,
        }),
      });
      if (result.ok) return { ok: true };
    } catch {
      return { ok: false, reason: 'provider_error' };
    }
  }

  return {
    ok: false,
    reason: brevoKey || resendKey ? 'provider_error' : 'missing_config',
  };
}

export async function requestPasswordReset(
  env: PasswordResetEnv,
  emailInput: unknown,
  clientIp: string,
  _context?: PasswordResetContext,
  fetcher: typeof fetch = fetch,
) {
  const db = env.DB;
  await ensureEmailVerificationSchema(db);
  const ipHash = await sha256(clientIp || 'unknown');
  if (!(await rateLimit(db, `password-reset:ip:${ipHash}`, RATE_LIMIT_IP))) {
    return json(GENERIC_REQUEST);
  }

  if (!validEmail(emailInput)) {
    return fail('Ingresa un correo electrónico válido.', 400);
  }
  const email = emailInput.trim().toLowerCase();
  const emailHash = await sha256(email);
  if (
    !(await rateLimit(
      db,
      `password-reset:email:${emailHash}`,
      RATE_LIMIT_EMAIL,
    ))
  ) {
    return json(GENERIC_REQUEST);
  }

  if (!env.BREVO_API_KEY?.trim() && !env.RESEND_API_KEY?.trim()) {
    return fail(
      'El servicio de correo (Brevo) no está configurado en el servidor. Configura BREVO_API_KEY y BREVO_SENDER_EMAIL.',
      503,
    );
  }

  const user = await db
    .prepare("SELECT id,email FROM users WHERE lower(email)=lower(?) AND active=1 AND COALESCE(account_status,'active')='active'")
    .bind(email)
    .first<{ id: string; email: string }>();
  if (!user) {
    return fail('No encontramos una cuenta activa registrada con ese correo.', 404);
  }

  await db
    .prepare('DELETE FROM password_reset_tokens WHERE expires_at<=? OR (user_id=? AND used_at IS NULL)')
    .bind(new Date().toISOString(), user.id)
    .run();

  const code = generateSixDigitCode();
  const tokenHash = await sha256(`${email}:${code}`);
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  await db
    .prepare(
      'INSERT INTO password_reset_tokens(token_hash,user_id,expires_at,used_at,claim_id,created_at) VALUES(?,?,?,NULL,NULL,?)',
    )
    .bind(tokenHash, user.id, expiresAt, createdAt)
    .run();

  let delivery: DeliveryResult = { ok: false, reason: 'provider_error' };
  try {
    delivery = await deliverVerificationCodeEmail(env, user.email, code, fetcher);
  } catch {
    delivery = { ok: false, reason: 'provider_error' };
  }

  if (delivery.ok) {
    return json({
      ok: true,
      emailSent: true,
      message: 'Hemos enviado un código de verificación de 6 dígitos a tu correo.',
    });
  }

  await db
    .prepare('DELETE FROM password_reset_tokens WHERE token_hash=?')
    .bind(tokenHash)
    .run();

  return fail(
    delivery.reason === 'missing_config'
      ? 'El servicio de correo (Brevo) no está configurado en el servidor.'
      : 'No se pudo enviar el correo de recuperación con Brevo. Verifica tu BREVO_API_KEY y el remitente verificado.',
    delivery.reason === 'missing_config' ? 503 : 502,
  );
}

export async function confirmPasswordReset(
  env: PasswordResetEnv,
  tokenOrCodeInput: unknown,
  passwordInput: unknown,
  clientIp: string,
  emailInput?: unknown,
) {
  const db = env.DB;
  await ensureEmailVerificationSchema(db);
  const ipHash = await sha256(clientIp || 'unknown');
  if (
    !(await rateLimit(
      db,
      `password-reset-confirm:ip:${ipHash}`,
      RATE_LIMIT_CONFIRM_IP,
    ))
  ) {
    return fail(RESET_ERROR, 429);
  }

  if (!isValidNewPassword(passwordInput)) {
    return fail(PASSWORD_POLICY_ERROR);
  }

  const rawCode = typeof tokenOrCodeInput === 'string' ? tokenOrCodeInput.trim() : '';
  let tokenHash = '';

  if (/^\d{6}$/.test(rawCode) && validEmail(emailInput)) {
    const cleanEmail = emailInput.trim().toLowerCase();
    tokenHash = await sha256(`${cleanEmail}:${rawCode}`);
  } else if (/^[A-Za-z0-9_-]{20,128}$/.test(rawCode)) {
    tokenHash = await sha256(rawCode);
  } else {
    return fail(RESET_ERROR);
  }

  const stamp = new Date().toISOString();
  const tokenRow = await db
    .prepare(
      'SELECT t.user_id FROM password_reset_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.used_at IS NULL AND t.expires_at>? AND u.active=1',
    )
    .bind(tokenHash, stamp)
    .first<{ user_id: string }>();
  if (!tokenRow) return fail(RESET_ERROR);

  const password = await passwordHash(passwordInput);
  const claimId = crypto.randomUUID();
  const usedAt = new Date().toISOString();
  const results = (await db.batch([
    db
      .prepare(
        'UPDATE password_reset_tokens SET used_at=?,claim_id=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?',
      )
      .bind(usedAt, claimId, tokenHash, usedAt),
    db
      .prepare(
        'UPDATE users SET password_hash=?,password_salt=?,password_iterations=? WHERE active=1 AND id=(SELECT user_id FROM password_reset_tokens WHERE token_hash=? AND claim_id=? AND used_at=?)',
      )
      .bind(
        password.hash,
        password.salt,
        password.iterations,
        tokenHash,
        claimId,
        usedAt,
      ),
    db
      .prepare(
        'DELETE FROM sessions WHERE user_id=(SELECT user_id FROM password_reset_tokens WHERE token_hash=? AND claim_id=? AND used_at=?)',
      )
      .bind(tokenHash, claimId, usedAt),
    db
      .prepare(
        'DELETE FROM password_reset_tokens WHERE user_id=(SELECT user_id FROM password_reset_tokens WHERE token_hash=? AND claim_id=? AND used_at=?)',
      )
      .bind(tokenHash, claimId, usedAt),
  ])) as Array<{ meta?: { changes?: number } }>;

  if (
    Number(results?.[0]?.meta?.changes) !== 1 ||
    Number(results?.[1]?.meta?.changes) !== 1
  ) {
    return fail(RESET_ERROR);
  }

  return json(
    { ok: true },
    200,
    { 'set-cookie': passwordCookieExpired() },
  );
}

const VERIFY_ERROR = 'El código de verificación no es válido o ya venció. Solicita uno nuevo.';

export interface RegisterVerificationPayload {
  name?: unknown;
  document?: unknown;
  email?: unknown;
  password?: unknown;
  acceptedTerms?: unknown;
}

export async function registerWithEmailVerification(
  env: PasswordResetEnv,
  payload: RegisterVerificationPayload,
  clientIp: string,
  _context?: PasswordResetContext,
  fetcher: typeof fetch = fetch,
) {
  const db = env.DB;
  await ensureEmailVerificationSchema(db);
  const ipHash = await sha256(clientIp || 'unknown');
  if (!(await rateLimit(db, `register:ip:${ipHash}`, RATE_LIMIT_IP))) {
    return fail('Demasiados intentos de registro. Inténtalo más tarde.', 429);
  }

  const name = typeof payload?.name === 'string' ? payload.name.trim().slice(0, 100) : '';
  const email = typeof payload?.email === 'string' ? payload.email.trim().slice(0, 254).toLowerCase() : '';
  const password = typeof payload?.password === 'string' ? payload.password : '';
  const cleanDocument = typeof payload?.document === 'string'
    ? payload.document.replace(/\D/g, '').slice(0, 30)
    : '';

  if (name.length < 2 || !validEmail(email)) {
    return fail('Datos de registro inválidos. Verifica tu nombre y correo electrónico.', 400);
  }
  if (payload?.acceptedTerms === false) {
    return fail('Debes aceptar los términos y condiciones para crear tu cuenta.', 400);
  }
  if (!isValidNewPassword(password)) {
    return fail(PASSWORD_POLICY_ERROR, 400);
  }
  if (!env.BREVO_API_KEY?.trim() && !env.RESEND_API_KEY?.trim()) {
    return fail(
      'El servicio de correo (Brevo) no está configurado en el servidor. Configura BREVO_API_KEY y BREVO_SENDER_EMAIL.',
      503,
    );
  }

  const existing = await db
    .prepare("SELECT id, active, COALESCE(account_status, CASE WHEN active=1 THEN 'active' ELSE 'suspended' END) AS account_status FROM users WHERE lower(email)=lower(?)")
    .bind(email)
    .first<{ id: string; active: number; account_status: string }>();

  if (existing && existing.account_status === 'active' && Number(existing.active) === 1) {
    return fail('Este correo ya está registrado. Inicia sesión o recupera tu contraseña.', 409);
  }
  if (existing && existing.account_status === 'suspended') {
    return fail('Esta cuenta se encuentra desactivada.', 403);
  }

  const ph = await passwordHash(password);
  const createdAt = new Date().toISOString();
  const isNewPendingUser = !existing;
  const userId = existing ? existing.id : `usr_${crypto.randomUUID().replaceAll('-', '')}`;

  if (isNewPendingUser) {
    await db
      .prepare(
        "INSERT INTO users(id,name,email,document,password_hash,password_salt,password_iterations,role,active,account_status,created_at) VALUES(?,?,?,?,?,?,?,'customer',0,'pending',?)",
      )
      .bind(
        userId,
        name,
        email,
        cleanDocument || null,
        ph.hash,
        ph.salt,
        ph.iterations,
        createdAt,
      )
      .run();
  } else {
    await db
      .prepare(
        "UPDATE users SET name=?,document=?,password_hash=?,password_salt=?,password_iterations=?,active=0,account_status='pending' WHERE id=?",
      )
      .bind(name, cleanDocument || null, ph.hash, ph.salt, ph.iterations, userId)
      .run();
  }

  await db
    .prepare('DELETE FROM email_verification_tokens WHERE expires_at<=? OR (user_id=? AND used_at IS NULL)')
    .bind(createdAt, userId)
    .run();

  const code = generateSixDigitCode();
  const tokenHash = await sha256(`verify:${email}:${code}`);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  await db
    .prepare(
      'INSERT INTO email_verification_tokens(token_hash,user_id,expires_at,used_at,claim_id,created_at) VALUES(?,?,?,NULL,NULL,?)',
    )
    .bind(tokenHash, userId, expiresAt, createdAt)
    .run();

  let delivery: DeliveryResult = { ok: false, reason: 'provider_error' };
  try {
    delivery = await deliverVerificationCodeEmail(env, email, code, fetcher, 'verify');
  } catch {
    delivery = { ok: false, reason: 'provider_error' };
  }

  if (delivery.ok) {
    return json(
      {
        ok: true,
        emailSent: true,
        needsVerification: true,
        email,
        message: 'Te enviamos un código de verificación de 6 dígitos a tu correo para activar tu cuenta.',
      },
      201,
    );
  }

  await db
    .prepare('DELETE FROM email_verification_tokens WHERE token_hash=?')
    .bind(tokenHash)
    .run();
  if (isNewPendingUser) {
    await db
      .prepare("DELETE FROM users WHERE id=? AND account_status='pending'")
      .bind(userId)
      .run();
  }

  return fail(
    delivery.reason === 'missing_config'
      ? 'El servicio de correo (Brevo) no está configurado en el servidor.'
      : 'No se pudo enviar el correo de verificación con Brevo. Verifica tu BREVO_API_KEY y el remitente verificado.',
    delivery.reason === 'missing_config' ? 503 : 502,
  );
}

export async function verifyEmailCode(
  env: PasswordResetEnv,
  emailInput: unknown,
  codeInput: unknown,
  clientIp: string,
) {
  const db = env.DB;
  await ensureEmailVerificationSchema(db);
  const ipHash = await sha256(clientIp || 'unknown');
  if (!(await rateLimit(db, `verify-email:ip:${ipHash}`, RATE_LIMIT_CONFIRM_IP))) {
    return fail('Demasiados intentos de verificación. Inténtalo más tarde.', 429);
  }

  if (!validEmail(emailInput)) {
    return fail('Ingresa un correo electrónico válido.', 400);
  }
  const email = emailInput.trim().toLowerCase();
  const code = typeof codeInput === 'string' ? codeInput.trim() : '';
  if (!/^\d{6}$/.test(code)) {
    return fail('Ingresa el código de verificación de 6 dígitos.', 400);
  }

  const tokenHash = await sha256(`verify:${email}:${code}`);
  const stamp = new Date().toISOString();
  const tokenRow = await db
    .prepare(
      'SELECT t.user_id FROM email_verification_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND lower(u.email)=lower(?) AND t.used_at IS NULL AND t.expires_at>?',
    )
    .bind(tokenHash, email, stamp)
    .first<{ user_id: string }>();

  if (!tokenRow) {
    return fail(VERIFY_ERROR, 400);
  }

  const claimId = crypto.randomUUID();
  const usedAt = new Date().toISOString();
  const results = (await db.batch([
    db
      .prepare(
        'UPDATE email_verification_tokens SET used_at=?,claim_id=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?',
      )
      .bind(usedAt, claimId, tokenHash, usedAt),
    db
      .prepare("UPDATE users SET active=1, account_status='active' WHERE id=?")
      .bind(tokenRow.user_id),
    db
      .prepare('DELETE FROM email_verification_tokens WHERE user_id=? AND token_hash<>?')
      .bind(tokenRow.user_id, tokenHash),
  ])) as Array<{ meta?: { changes?: number } }>;

  if (
    Number(results?.[0]?.meta?.changes) !== 1 ||
    Number(results?.[1]?.meta?.changes) !== 1
  ) {
    return fail(VERIFY_ERROR, 400);
  }

  return json({
    ok: true,
    message: 'Cuenta verificada correctamente. Ya puedes iniciar sesión.',
  });
}

export async function resendEmailVerificationCode(
  env: PasswordResetEnv,
  emailInput: unknown,
  clientIp: string,
  _context?: PasswordResetContext,
  fetcher: typeof fetch = fetch,
) {
  const db = env.DB;
  await ensureEmailVerificationSchema(db);
  const ipHash = await sha256(clientIp || 'unknown');
  if (!(await rateLimit(db, `resend-verify:ip:${ipHash}`, RATE_LIMIT_IP))) {
    return fail('Demasiadas solicitudes. Espera unos minutos e inténtalo de nuevo.', 429);
  }

  if (!validEmail(emailInput)) {
    return fail('Ingresa un correo electrónico válido.', 400);
  }
  const email = emailInput.trim().toLowerCase();
  const emailHash = await sha256(email);
  if (!(await rateLimit(db, `resend-verify:email:${emailHash}`, RATE_LIMIT_EMAIL))) {
    return fail('Has solicitado demasiados códigos. Espera unos minutos antes de reintentar.', 429);
  }

  if (!env.BREVO_API_KEY?.trim() && !env.RESEND_API_KEY?.trim()) {
    return fail(
      'El servicio de correo (Brevo) no está configurado en el servidor. Configura BREVO_API_KEY y BREVO_SENDER_EMAIL.',
      503,
    );
  }

  const user = await db
    .prepare("SELECT id, email, active, COALESCE(account_status, CASE WHEN active=1 THEN 'active' ELSE 'suspended' END) AS account_status FROM users WHERE lower(email)=lower(?)")
    .bind(email)
    .first<{ id: string; email: string; active: number; account_status: string }>();

  if (!user) {
    return fail('No encontramos una cuenta registrada con ese correo.', 404);
  }
  if (user.account_status === 'active' && Number(user.active) === 1) {
    return fail('Esta cuenta ya fue verificada. Ya puedes iniciar sesión.', 409);
  }
  if (user.account_status === 'suspended') {
    return fail('Esta cuenta se encuentra desactivada.', 403);
  }

  const nowIso = new Date().toISOString();
  await db
    .prepare('DELETE FROM email_verification_tokens WHERE expires_at<=? OR (user_id=? AND used_at IS NULL)')
    .bind(nowIso, user.id)
    .run();

  const code = generateSixDigitCode();
  const tokenHash = await sha256(`verify:${user.email.toLowerCase()}:${code}`);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  await db
    .prepare(
      'INSERT INTO email_verification_tokens(token_hash,user_id,expires_at,used_at,claim_id,created_at) VALUES(?,?,?,NULL,NULL,?)',
    )
    .bind(tokenHash, user.id, expiresAt, nowIso)
    .run();

  let delivery: DeliveryResult = { ok: false, reason: 'provider_error' };
  try {
    delivery = await deliverVerificationCodeEmail(env, user.email, code, fetcher, 'verify');
  } catch {
    delivery = { ok: false, reason: 'provider_error' };
  }

  if (delivery.ok) {
    return json({
      ok: true,
      emailSent: true,
      message: 'Te enviamos un nuevo código de verificación de 6 dígitos a tu correo.',
    });
  }

  await db
    .prepare('DELETE FROM email_verification_tokens WHERE token_hash=?')
    .bind(tokenHash)
    .run();

  return fail(
    delivery.reason === 'missing_config'
      ? 'El servicio de correo (Brevo) no está configurado en el servidor.'
      : 'No se pudo reenviar el código con Brevo. Verifica tu BREVO_API_KEY y el remitente verificado.',
    delivery.reason === 'missing_config' ? 503 : 502,
  );
}
