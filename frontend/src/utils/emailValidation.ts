export const EMAIL_REGEX =
  /^[a-zA-Z0-9]+([._%+-][a-zA-Z0-9]+)*@[a-zA-Z0-9-]{2,}(\.[a-zA-Z0-9-]{2,})*\.[a-zA-Z]{2,10}$/;

export const EMAIL_HTML_PATTERN =
  '^[a-zA-Z0-9]+([._%+\\-][a-zA-Z0-9]+)*@[a-zA-Z0-9\\-]{2,}(\\.[a-zA-Z0-9\\-]{2,})*\\.[a-zA-Z]{2,10}$';

export const EMAIL_FORMAT_ERROR =
  'Ingresa un correo completo válido (ej: usuario@gmail.com, @outlook.com, @hotmail.com)';

export const EMAIL_PLACEHOLDER = 'ejemplo@gmail.com';

export function isValidEmail(value: string): boolean {
  if (typeof value !== 'string') return false;
  const clean = value.trim().toLowerCase();
  if (clean.length < 6 || clean.length > 254) return false;
  if (!EMAIL_REGEX.test(clean)) return false;

  const [, domain] = clean.split('@');
  if (!domain || domain.startsWith('-') || domain.endsWith('-') || domain.includes('..')) {
    return false;
  }

  return true;
}
