export const PASSWORD_POLICY_ERROR =
  'La contraseña debe tener entre 8 y 128 caracteres e incluir al menos una mayúscula, una minúscula, un número y un símbolo.';

export function isValidNewPassword(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) {
    return false;
  }

  return (
    /\p{Lu}/u.test(value) &&
    /\p{Ll}/u.test(value) &&
    /\p{N}/u.test(value) &&
    /[\p{P}\p{S}]/u.test(value)
  );
}
