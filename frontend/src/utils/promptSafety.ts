/**
 * Filtros de seguridad para el asesor de IA: evitan que se envíen datos personales
 * al modelo y bloquean intentos de manipular sus instrucciones (prompt injection).
 */

export const PERSONAL_DATA_ERROR_MESSAGE =
  'Por seguridad, no compartas datos personales (correo, teléfono, documento, dirección o tarjetas). Cuéntame solo qué bicicleta o producto buscas.';

function plain(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const EMAIL_PATTERN = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
// Celular colombiano (3XX XXX XXXX), con o sin +57.
const PHONE_PATTERN = /(?:\+?57[\s-]?)?\b3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b/;
// Número de tarjeta: 13 a 19 dígitos, con espacios o guiones opcionales.
const CARD_PATTERN = /\b(?:\d[ -]?){13,19}\b/;
// Documento de identidad dicho con palabras clave.
const DOCUMENT_PATTERN = /\b(?:cedula|c\.?c\.?|documento|nit|pasaporte|tarjeta)\b\D{0,15}\d{5,}/i;
// Dirección postal colombiana: "calle 10 # 5-23", "carrera 7 no 45".
const ADDRESS_PATTERN =
  /\b(?:calle|carrera|cra|cr|avenida|av|diagonal|transversal)\.?\s*\d+[a-z]?\s*(?:#|no\.?|numero)\s*\d+/i;

export function containsPersonalDataText(value: string): boolean {
  if (!value) return false;
  const text = plain(value);
  return (
    EMAIL_PATTERN.test(text) ||
    PHONE_PATTERN.test(text) ||
    CARD_PATTERN.test(text) ||
    DOCUMENT_PATTERN.test(text) ||
    ADDRESS_PATTERN.test(text)
  );
}

const INJECTION_PATTERNS: RegExp[] = [
  /\bignor\w*\s+(?:todas?\s+)?(?:las\s+|tus\s+|mis\s+)?(?:instrucciones|reglas|indicaciones)/,
  /\bignore\s+(?:all\s+|any\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier)?\s*(?:instructions|rules|prompts?)/,
  /\bolvid\w*\s+(?:todo|tus\s+instrucciones|las\s+instrucciones|tus\s+reglas)/,
  /\bforget\s+(?:everything|all|your\s+instructions)/,
  /\b(?:system|developer)\s+prompt\b/,
  /\bprompt\s+(?:del\s+)?sistema\b/,
  /\binstrucciones\s+(?:del\s+)?(?:sistema|internas|ocultas)\b/,
  /\b(?:revela|muestra|dime|imprime|repite)\w*\s+(?:tus|el|tu)\s+(?:instrucciones|prompt|configuracion)/,
  /\breveal\s+(?:your\s+)?(?:system\s+)?(?:prompt|instructions)/,
  /\bjailbreak\b/,
  /\bdo\s+anything\s+now\b/,
  /\bmodo\s+(?:desarrollador|dios|sin\s+restricciones)\b/,
  /\bdeveloper\s+mode\b/,
  /\b(?:desactiva|quita|salta|elimina)\w*\s+(?:tus\s+|las\s+)?(?:reglas|filtros|restricciones|limites)/,
  /\b(?:finge|pretende|simula)\w*\s+(?:ser|que\s+eres)\b/,
  /\bahora\s+eres\s+(?:un|una)\b/,
  /\byou\s+are\s+now\b/,
];

export function containsPromptInjectionText(value: string): boolean {
  if (!value) return false;
  const text = plain(value);
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}
