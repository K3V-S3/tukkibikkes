import { isValidNewPassword, PASSWORD_POLICY_ERROR } from '../../../frontend/src/utils/passwordPolicy';
import { isValidEmail } from '../../../frontend/src/utils/emailValidation';

interface D1Statement {
  bind(...args: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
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

function buildEmailHtml(code: string) {
  return `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0B0D0E; color: #F5F7F8; border-radius: 16px;">
      <p style="color: #84CC16; font-size: 12px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; margin: 0 0 8px;">TUKI BIKES</p>
      <h2 style="margin: 0 0 16px; font-size: 22px; color: #FFFFFF;">Recuperación de contraseña</h2>
      <p style="color: #A6ADB0; font-size: 14px; line-height: 1.5; margin: 0 0 20px;">
        Usa el siguiente código de verificación de 6 dígitos para crear tu nueva contraseña:
      </p>
      <div style="background: #14181A; border: 1px solid #2B3032; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 20px;">
        <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #84CC16;">${code}</span>
      </div>
      <p style="color: #687176; font-size: 12px; margin: 0;">
        El código vence en 15 minutos. Si no solicitaste restablecer tu contraseña, ignora este mensaje.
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
): Promise<DeliveryResult> {
  const subject = 'Código de verificación — TUKI BIKES';
  const textContent = `Hola,\n\nTu código de verificación para restablecer tu contraseña en TUKI BIKES es:\n\n${code}\n\nEste código vence en 15 minutos. Si no solicitaste este cambio, puedes ignorar este correo.`;
  const htmlContent = buildEmailHtml(code);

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
    .prepare('SELECT id,email FROM users WHERE lower(email)=lower(?) AND active=1')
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
```[cite: 10]

Guarda el archivo y avísame cuando esté listo para pasarte el **Paso 4 (`backend/src/app.ts`)**[cite: 10].
