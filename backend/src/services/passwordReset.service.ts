import { isValidNewPassword, PASSWORD_POLICY_ERROR } from '../../../frontend/src/utils/passwordPolicy';
import { isValidEmail } from '../../../frontend/src/utils/emailValidation';

interface DeclaracionD1 {
  bind(...args: unknown[]): DeclaracionD1;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

interface BaseDatosD1 {
  prepare(sql: string): DeclaracionD1;
  batch(statements: DeclaracionD1[]): Promise<unknown>;
}

export interface EntornoRestablecerClave {
  DB: BaseDatosD1;
  APP_PUBLIC_URL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
}

export interface ContextoRestablecerClave {
  waitUntil(promise: Promise<unknown>): void;
}

const CABECERAS_JSON = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

const RESPUESTA_GENERICA = {
  ok: true,
  emailSent: true,
  message:
    'Si existe una cuenta con ese correo, recibirás un código de verificación de 6 dígitos para restablecer tu contraseña.',
};

const ERROR_RESTABLECER = 'El código de verificación no es válido o ya venció. Solicita uno nuevo.';
const ERROR_VERIFICAR = 'El código de verificación no es válido o ya venció. Solicita uno nuevo.';
const codificadorUtf8 = new TextEncoder();
const VENTANA_LIMITE_MS = 60 * 60 * 1000;
const LIMITE_IP = 30;
const LIMITE_CORREO = 10;
const LIMITE_CONFIRMAR_IP = 30;
const ITERACIONES_CLAVE = 100_000;

function responderJson(cuerpo: unknown, estado = 200, extra: HeadersInit = {}) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...CABECERAS_JSON, ...extra },
  });
}

function fallar(mensaje: string, estado = 400) {
  return responderJson({ error: mensaje }, estado);
}

function correoValido(valor: unknown): valor is string {
  return typeof valor === 'string' && isValidEmail(valor);
}

function generarCodigoSeisDigitos() {
  const aleatorio = crypto.getRandomValues(new Uint32Array(1))[0];
  return String(100000 + (aleatorio % 900000));
}

async function hashSha256(valor: string) {
  const digest = await crypto.subtle.digest('SHA-256', codificadorUtf8.encode(valor));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function aplicarLimiteTasa(
  db: BaseDatosD1,
  clave: string,
  maximo: number,
  ventanaMs = VENTANA_LIMITE_MS,
) {
  try {
    const cubo = `${clave}:${Math.floor(Date.now() / ventanaMs)}`;
    const resultado = await db
      .prepare(
        'INSERT INTO rate_limits(bucket,count,reset_at) VALUES(?,?,?) ON CONFLICT(bucket) DO UPDATE SET count=rate_limits.count+1,reset_at=excluded.reset_at WHERE rate_limits.count<?',
      )
      .bind(cubo, 1, Date.now() + ventanaMs, maximo)
      .run();
    return Number(resultado?.meta?.changes) === 1;
  } catch {
    return true;
  }
}

function cookieSesionExpirada() {
  return 'tuki_session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax';
}

async function hashearClave(clave: string) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const llave = await crypto.subtle.importKey(
    'raw',
    codificadorUtf8.encode(clave),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: sal,
      iterations: ITERACIONES_CLAVE,
      hash: 'SHA-256',
    },
    llave,
    256,
  );
  const hash = [...new Uint8Array(bits)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return {
    hash,
    salt: btoa(String.fromCharCode(...sal)),
    iterations: ITERACIONES_CLAVE,
  };
}

type PropositoCorreo = 'reset' | 'verify';

function construirHtmlCorreo(codigo: string, proposito: PropositoCorreo = 'reset') {
  const esVerificacion = proposito === 'verify';
  const titulo = esVerificacion ? 'Verifica tu correo electrónico' : 'Recuperación de contraseña';
  const introduccion = esVerificacion
    ? 'Usa el siguiente código de verificación de 6 dígitos para activar tu cuenta en TUKI BIKES:'
    : 'Usa el siguiente código de verificación de 6 dígitos para crear tu nueva contraseña:';
  const pie = esVerificacion
    ? 'El código vence en 30 minutos. Si no creaste una cuenta en TUKI BIKES, ignora este mensaje.'
    : 'El código vence en 15 minutos. Si no solicitaste restablecer tu contraseña, ignora este mensaje.';

  return `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0B0D0E; color: #F5F7F8; border-radius: 16px;">
      <p style="color: #84CC16; font-size: 12px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; margin: 0 0 8px;">TUKI BIKES</p>
      <h2 style="margin: 0 0 16px; font-size: 22px; color: #FFFFFF;">${titulo}</h2>
      <p style="color: #A6ADB0; font-size: 14px; line-height: 1.5; margin: 0 0 20px;">
        ${introduccion}
      </p>
      <div style="background: #14181A; border: 1px solid #2B3032; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 20px;">
        <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #84CC16;">${codigo}</span>
      </div>
      <p style="color: #687176; font-size: 12px; margin: 0;">
        ${pie}
      </p>
    </div>
  `;
}

type ResultadoEnvio =
  | { ok: true }
  | { ok: false; motivo: 'missing_config' | 'provider_error' };

async function enviarCodigoPorCorreo(
  entorno: EntornoRestablecerClave,
  correo: string,
  codigo: string,
  fetcher: typeof fetch,
  proposito: PropositoCorreo = 'reset',
): Promise<ResultadoEnvio> {
  const esVerificacion = proposito === 'verify';
  const asunto = esVerificacion
    ? 'Verifica tu cuenta — TUKI BIKES'
    : 'Código de verificación — TUKI BIKES';
  const textoPlano = esVerificacion
    ? `Hola,\n\nTu código de verificación para activar tu cuenta en TUKI BIKES es:\n\n${codigo}\n\nEste código vence en 30 minutos. Si no creaste esta cuenta, puedes ignorar este correo.`
    : `Hola,\n\nTu código de verificación para restablecer tu contraseña en TUKI BIKES es:\n\n${codigo}\n\nEste código vence en 15 minutos. Si no solicitaste este cambio, puedes ignorar este correo.`;
  const htmlContenido = construirHtmlCorreo(codigo, proposito);

  const claveBrevo = entorno.BREVO_API_KEY?.trim();
  const remitenteBrevo = entorno.BREVO_SENDER_EMAIL?.trim() || 'kevinse24@gmail.com';
  const nombreRemitenteBrevo = entorno.BREVO_SENDER_NAME?.trim() || 'TUKI BIKES';

  if (claveBrevo) {
    try {
      const resBrevo = await fetcher('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': claveBrevo,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: nombreRemitenteBrevo, email: remitenteBrevo },
          to: [{ email: correo }],
          subject: asunto,
          textContent: textoPlano,
          htmlContent,
        }),
      });
      if (resBrevo.ok) return { ok: true };
      const detalleError = await resBrevo.text().catch(() => '');
      console.error(`[Brevo] Error al enviar correo (${resBrevo.status}): ${detalleError.slice(0, 240)}`);
    } catch (err) {
      console.error('[Brevo] Error de red:', err instanceof Error ? err.message : 'unknown');
    }
  }

  const claveResend = entorno.RESEND_API_KEY?.trim();
  if (claveResend) {
    const direccionRemitente =
      entorno.RESEND_FROM?.trim() || 'TUKI BIKES <onboarding@resend.dev>';
    try {
      const resultado = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${claveResend}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: direccionRemitente,
          to: [correo],
          subject: asunto,
          text: textoPlano,
          html: htmlContenido,
        }),
      });
      if (resultado.ok) return { ok: true };
    } catch {
      return { ok: false, motivo: 'provider_error' };
    }
  }

  return {
    ok: false,
    motivo: claveBrevo || claveResend ? 'provider_error' : 'missing_config',
  };
}

export async function requestPasswordReset(
  env: EntornoRestablecerClave,
  emailInput: unknown,
  clientIp: string,
  _context?: ContextoRestablecerClave,
  fetcher: typeof fetch = fetch,
) {
  const db = env.DB;
  const hashIp = await hashSha256(clientIp || 'unknown');
  if (!(await aplicarLimiteTasa(db, `password-reset:ip:${hashIp}`, LIMITE_IP))) {
    return responderJson(RESPUESTA_GENERICA);
  }

  if (!correoValido(emailInput)) {
    return fallar('Ingresa un correo electrónico válido.', 400);
  }
  const correo = emailInput.trim().toLowerCase();
  const hashCorreo = await hashSha256(correo);
  if (!(await aplicarLimiteTasa(db, `password-reset:email:${hashCorreo}`, LIMITE_CORREO))) {
    return responderJson(RESPUESTA_GENERICA);
  }

  if (!env.BREVO_API_KEY?.trim() && !env.RESEND_API_KEY?.trim()) {
    return fallar(
      'El servicio de correo (Brevo) no está configurado en el servidor. Configura BREVO_API_KEY y BREVO_SENDER_EMAIL.',
      503,
    );
  }

  const usuario = await db
    .prepare("SELECT id,email FROM users WHERE lower(email)=lower(?) AND active=1 AND COALESCE(account_status,'activo')='activo'")
    .bind(correo)
    .first<{ id: string; email: string }>();
  if (!usuario) {
    return fallar('No encontramos una cuenta activa registrada con ese correo.', 404);
  }

  await db
    .prepare('DELETE FROM password_reset_tokens WHERE expires_at<=? OR (user_id=? AND used_at IS NULL)')
    .bind(new Date().toISOString(), usuario.id)
    .run();

  const codigo = generarCodigoSeisDigitos();
  const hashToken = await hashSha256(`${correo}:${codigo}`);
  const creadoEn = new Date().toISOString();
  const venceEn = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  await db
    .prepare(
      'INSERT INTO password_reset_tokens(token_hash,user_id,expires_at,used_at,claim_id,created_at) VALUES(?,?,?,NULL,NULL,?)',
    )
    .bind(hashToken, usuario.id, venceEn, creadoEn)
    .run();

  let envio: ResultadoEnvio = { ok: false, motivo: 'provider_error' };
  try {
    envio = await enviarCodigoPorCorreo(env, usuario.email, codigo, fetcher);
  } catch {
    envio = { ok: false, motivo: 'provider_error' };
  }

  if (envio.ok) {
    return responderJson({
      ok: true,
      emailSent: true,
      message: 'Hemos enviado un código de verificación de 6 dígitos a tu correo.',
    });
  }

  await db
    .prepare('DELETE FROM password_reset_tokens WHERE token_hash=?')
    .bind(hashToken)
    .run();

  return fallar(
    envio.motivo === 'missing_config'
      ? 'El servicio de correo (Brevo) no está configurado en el servidor.'
      : 'No se pudo enviar el correo de recuperación con Brevo. Verifica tu BREVO_API_KEY y el remitente verificado.',
    envio.motivo === 'missing_config' ? 503 : 502,
  );
}

export async function confirmPasswordReset(
  env: EntornoRestablecerClave,
  tokenOrCodeInput: unknown,
  passwordInput: unknown,
  clientIp: string,
  emailInput?: unknown,
) {
  const db = env.DB;
  const hashIp = await hashSha256(clientIp || 'unknown');
  if (!(await aplicarLimiteTasa(db, `password-reset-confirm:ip:${hashIp}`, LIMITE_CONFIRMAR_IP))) {
    return fallar(ERROR_RESTABLECER, 429);
  }

  if (!isValidNewPassword(passwordInput)) {
    return fallar(PASSWORD_POLICY_ERROR);
  }

  const codigoCrudo = typeof tokenOrCodeInput === 'string' ? tokenOrCodeInput.trim() : '';
  let hashToken = '';

  if (/^\d{6}$/.test(codigoCrudo) && correoValido(emailInput)) {
    const correoLimpio = emailInput.trim().toLowerCase();
    hashToken = await hashSha256(`${correoLimpio}:${codigoCrudo}`);
  } else if (/^[A-Za-z0-9_-]{20,128}$/.test(codigoCrudo)) {
    hashToken = await hashSha256(codigoCrudo);
  } else {
    return fallar(ERROR_RESTABLECER);
  }

  const marcaTiempo = new Date().toISOString();
  const filaToken = await db
    .prepare(
      'SELECT t.user_id FROM password_reset_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.used_at IS NULL AND t.expires_at>? AND u.active=1',
    )
    .bind(hashToken, marcaTiempo)
    .first<{ user_id: string }>();
  if (!filaToken) return fallar(ERROR_RESTABLECER);

  const claveHasheada = await hashearClave(passwordInput);
  const idReclamo = crypto.randomUUID();
  const usadoEn = new Date().toISOString();
  const resultados = (await db.batch([
    db
      .prepare(
        'UPDATE password_reset_tokens SET used_at=?,claim_id=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?',
      )
      .bind(usadoEn, idReclamo, hashToken, usadoEn),
    db
      .prepare(
        'UPDATE users SET password_hash=?,password_salt=?,password_iterations=? WHERE active=1 AND id=(SELECT user_id FROM password_reset_tokens WHERE token_hash=? AND claim_id=? AND used_at=?)',
      )
      .bind(
        claveHasheada.hash,
        claveHasheada.salt,
        claveHasheada.iterations,
        hashToken,
        idReclamo,
        usadoEn,
      ),
    db
      .prepare(
        'DELETE FROM sessions WHERE user_id=(SELECT user_id FROM password_reset_tokens WHERE token_hash=? AND claim_id=? AND used_at=?)',
      )
      .bind(hashToken, idReclamo, usadoEn),
    db
      .prepare(
        'DELETE FROM password_reset_tokens WHERE user_id=(SELECT user_id FROM password_reset_tokens WHERE token_hash=? AND claim_id=? AND used_at=?)',
      )
      .bind(hashToken, idReclamo, usadoEn),
  ])) as Array<{ meta?: { changes?: number } }>;

  if (
    Number(resultados?.[0]?.meta?.changes) !== 1 ||
    Number(resultados?.[1]?.meta?.changes) !== 1
  ) {
    return fallar(ERROR_RESTABLECER);
  }

  return responderJson(
    { ok: true },
    200,
    { 'set-cookie': cookieSesionExpirada() },
  );
}

export interface DatosRegistroVerificacion {
  name?: unknown;
  document?: unknown;
  email?: unknown;
  password?: unknown;
  acceptedTerms?: unknown;
}

export async function registerWithEmailVerification(
  env: EntornoRestablecerClave,
  payload: DatosRegistroVerificacion,
  clientIp: string,
  _context?: ContextoRestablecerClave,
  fetcher: typeof fetch = fetch,
) {
  const db = env.DB;
  const hashIp = await hashSha256(clientIp || 'unknown');
  if (!(await aplicarLimiteTasa(db, `register:ip:${hashIp}`, LIMITE_IP))) {
    return fallar('Demasiados intentos de registro. Inténtalo más tarde.', 429);
  }

  const nombre = typeof payload?.name === 'string' ? payload.name.trim().slice(0, 100) : '';
  const correo = typeof payload?.email === 'string' ? payload.email.trim().slice(0, 254).toLowerCase() : '';
  const clave = typeof payload?.password === 'string' ? payload.password : '';
  const documentoLimpio = typeof payload?.document === 'string'
    ? payload.document.replace(/\D/g, '').slice(0, 30)
    : '';

  if (nombre.length < 2 || !correoValido(correo)) {
    return fallar('Datos de registro inválidos. Verifica tu nombre y correo electrónico.', 400);
  }
  if (payload?.acceptedTerms === false) {
    return fallar('Debes aceptar los términos y condiciones para crear tu cuenta.', 400);
  }
  if (!isValidNewPassword(clave)) {
    return fallar(PASSWORD_POLICY_ERROR, 400);
  }
  if (!env.BREVO_API_KEY?.trim() && !env.RESEND_API_KEY?.trim()) {
    return fallar(
      'El servicio de correo (Brevo) no está configurado en el servidor. Configura BREVO_API_KEY y BREVO_SENDER_EMAIL.',
      503,
    );
  }

  const existente = await db
    .prepare("SELECT id, active, COALESCE(account_status, CASE WHEN active=1 THEN 'activo' ELSE 'suspendido' END) AS account_status FROM users WHERE lower(email)=lower(?)")
    .bind(correo)
    .first<{ id: string; active: number; account_status: string }>();

  if (existente && existente.account_status === 'activo' && Number(existente.active) === 1) {
    return fallar('Este correo ya está registrado. Inicia sesión o recupera tu contraseña.', 409);
  }
  if (existente && existente.account_status === 'suspendido') {
    return fallar('Esta cuenta se encuentra desactivada.', 403);
  }

  const claveHasheada = await hashearClave(clave);
  const creadoEn = new Date().toISOString();
  const esUsuarioPendienteNuevo = !existente;
  const idUsuario = existente ? existente.id : `usr_${crypto.randomUUID().replaceAll('-', '')}`;

  if (esUsuarioPendienteNuevo) {
    await db
      .prepare(
        "INSERT INTO users(id,name,email,document,password_hash,password_salt,password_iterations,role,active,account_status,created_at) VALUES(?,?,?,?,?,?,?,'customer',0,'pendiente',?)",
      )
      .bind(
        idUsuario,
        nombre,
        correo,
        documentoLimpio || null,
        claveHasheada.hash,
        claveHasheada.salt,
        claveHasheada.iterations,
        creadoEn,
      )
      .run();
  } else {
    await db
      .prepare(
        "UPDATE users SET name=?,document=?,password_hash=?,password_salt=?,password_iterations=?,active=0,account_status='pendiente' WHERE id=?",
      )
      .bind(nombre, documentoLimpio || null, claveHasheada.hash, claveHasheada.salt, claveHasheada.iterations, idUsuario)
      .run();
  }

  await db
    .prepare('DELETE FROM email_verification_tokens WHERE expires_at<=? OR (user_id=? AND used_at IS NULL)')
    .bind(creadoEn, idUsuario)
    .run();

  const codigo = generarCodigoSeisDigitos();
  const hashToken = await hashSha256(`verify:${correo}:${codigo}`);
  const venceEn = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  await db
    .prepare(
      'INSERT INTO email_verification_tokens(token_hash,user_id,expires_at,used_at,claim_id,created_at) VALUES(?,?,?,NULL,NULL,?)',
    )
    .bind(hashToken, idUsuario, venceEn, creadoEn)
    .run();

  let envio: ResultadoEnvio = { ok: false, motivo: 'provider_error' };
  try {
    envio = await enviarCodigoPorCorreo(env, correo, codigo, fetcher, 'verify');
  } catch {
    envio = { ok: false, motivo: 'provider_error' };
  }

  if (envio.ok) {
    return responderJson(
      {
        ok: true,
        emailSent: true,
        needsVerification: true,
        email: correo,
        message: 'Te enviamos un código de verificación de 6 dígitos a tu correo para activar tu cuenta.',
      },
      201,
    );
  }

  await db
    .prepare('DELETE FROM email_verification_tokens WHERE token_hash=?')
    .bind(hashToken)
    .run();
  if (esUsuarioPendienteNuevo) {
    await db
      .prepare("DELETE FROM users WHERE id=? AND account_status='pendiente'")
      .bind(idUsuario)
      .run();
  }

  return fallar(
    envio.motivo === 'missing_config'
      ? 'El servicio de correo (Brevo) no está configurado en el servidor.'
      : 'No se pudo enviar el correo de verificación con Brevo. Verifica tu BREVO_API_KEY y el remitente verificado.',
    envio.motivo === 'missing_config' ? 503 : 502,
  );
}

export async function verifyEmailCode(
  env: EntornoRestablecerClave,
  emailInput: unknown,
  codeInput: unknown,
  clientIp: string,
) {
  const db = env.DB;
  const hashIp = await hashSha256(clientIp || 'unknown');
  if (!(await aplicarLimiteTasa(db, `verify-email:ip:${hashIp}`, LIMITE_CONFIRMAR_IP))) {
    return fallar('Demasiados intentos de verificación. Inténtalo más tarde.', 429);
  }

  if (!correoValido(emailInput)) {
    return fallar('Ingresa un correo electrónico válido.', 400);
  }
  const correo = emailInput.trim().toLowerCase();
  const codigo = typeof codeInput === 'string' ? codeInput.trim() : '';
  if (!/^\d{6}$/.test(codigo)) {
    return fallar('Ingresa el código de verificación de 6 dígitos.', 400);
  }

  const hashToken = await hashSha256(`verify:${correo}:${codigo}`);
  const marcaTiempo = new Date().toISOString();
  const filaToken = await db
    .prepare(
      'SELECT t.user_id FROM email_verification_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND lower(u.email)=lower(?) AND t.used_at IS NULL AND t.expires_at>?',
    )
    .bind(hashToken, correo, marcaTiempo)
    .first<{ user_id: string }>();

  if (!filaToken) {
    return fallar(ERROR_VERIFICAR, 400);
  }

  const idReclamo = crypto.randomUUID();
  const usadoEn = new Date().toISOString();
  const resultados = (await db.batch([
    db
      .prepare(
        'UPDATE email_verification_tokens SET used_at=?,claim_id=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?',
      )
      .bind(usadoEn, idReclamo, hashToken, usadoEn),
    db
      .prepare("UPDATE users SET active=1, account_status='activo' WHERE id=?")
      .bind(filaToken.user_id),
    db
      .prepare('DELETE FROM email_verification_tokens WHERE user_id=? AND token_hash<>?')
      .bind(filaToken.user_id, hashToken),
  ])) as Array<{ meta?: { changes?: number } }>;

  if (
    Number(resultados?.[0]?.meta?.changes) !== 1 ||
    Number(resultados?.[1]?.meta?.changes) !== 1
  ) {
    return fallar(ERROR_VERIFICAR, 400);
  }

  return responderJson({
    ok: true,
    message: 'Cuenta verificada correctamente. Ya puedes iniciar sesión.',
  });
}

export async function resendEmailVerificationCode(
  env: EntornoRestablecerClave,
  emailInput: unknown,
  clientIp: string,
  _context?: ContextoRestablecerClave,
  fetcher: typeof fetch = fetch,
) {
  const db = env.DB;
  const hashIp = await hashSha256(clientIp || 'unknown');
  if (!(await aplicarLimiteTasa(db, `resend-verify:ip:${hashIp}`, LIMITE_IP))) {
    return fallar('Demasiadas solicitudes. Espera unos minutos e inténtalo de nuevo.', 429);
  }

  if (!correoValido(emailInput)) {
    return fallar('Ingresa un correo electrónico válido.', 400);
  }
  const correo = emailInput.trim().toLowerCase();
  const hashCorreo = await hashSha256(correo);
  if (!(await aplicarLimiteTasa(db, `resend-verify:email:${hashCorreo}`, LIMITE_CORREO))) {
    return fallar('Has solicitado demasiados códigos. Espera unos minutos antes de reintentar.', 429);
  }

  if (!env.BREVO_API_KEY?.trim() && !env.RESEND_API_KEY?.trim()) {
    return fallar(
      'El servicio de correo (Brevo) no está configurado en el servidor. Configura BREVO_API_KEY y BREVO_SENDER_EMAIL.',
      503,
    );
  }

  const usuario = await db
    .prepare("SELECT id, email, active, COALESCE(account_status, CASE WHEN active=1 THEN 'activo' ELSE 'suspendido' END) AS account_status FROM users WHERE lower(email)=lower(?)")
    .bind(correo)
    .first<{ id: string; email: string; active: number; account_status: string }>();

  if (!usuario) {
    return fallar('No encontramos una cuenta registrada con ese correo.', 404);
  }
  if (usuario.account_status === 'activo' && Number(usuario.active) === 1) {
    return fallar('Esta cuenta ya fue verificada. Ya puedes iniciar sesión.', 409);
  }
  if (usuario.account_status === 'suspendido') {
    return fallar('Esta cuenta se encuentra desactivada.', 403);
  }

  const ahoraIso = new Date().toISOString();
  await db
    .prepare('DELETE FROM email_verification_tokens WHERE expires_at<=? OR (user_id=? AND used_at IS NULL)')
    .bind(ahoraIso, usuario.id)
    .run();

  const codigo = generarCodigoSeisDigitos();
  const hashToken = await hashSha256(`verify:${usuario.email.toLowerCase()}:${codigo}`);
  const venceEn = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  await db
    .prepare(
      'INSERT INTO email_verification_tokens(token_hash,user_id,expires_at,used_at,claim_id,created_at) VALUES(?,?,?,NULL,NULL,?)',
    )
    .bind(hashToken, usuario.id, venceEn, ahoraIso)
    .run();

  let envio: ResultadoEnvio = { ok: false, motivo: 'provider_error' };
  try {
    envio = await enviarCodigoPorCorreo(env, usuario.email, codigo, fetcher, 'verify');
  } catch {
    envio = { ok: false, motivo: 'provider_error' };
  }

  if (envio.ok) {
    return responderJson({
      ok: true,
      emailSent: true,
      message: 'Te enviamos un nuevo código de verificación de 6 dígitos a tu correo.',
    });
  }

  await db
    .prepare('DELETE FROM email_verification_tokens WHERE token_hash=?')
    .bind(hashToken)
    .run();

  return fallar(
    envio.motivo === 'missing_config'
      ? 'El servicio de correo (Brevo) no está configurado en el servidor.'
      : 'No se pudo reenviar el código con Brevo. Verifica tu BREVO_API_KEY y el remitente verificado.',
    envio.motivo === 'missing_config' ? 503 : 502,
  );
}
```[cite: 1]

3. Guarda el archivo (`Ctrl + S`).

Avísame cuando tengas listo este paso y pasamos al **Paso 3** (`backend/src/app.ts`)[cite: 1].
