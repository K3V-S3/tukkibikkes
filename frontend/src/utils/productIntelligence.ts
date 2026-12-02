import type { Product } from '../types';
import { formatCOP } from './currency';
import { normalizeSearchText } from './search';

export interface ProductRecommendation {
  product: Product;
  reason: string;
  score: number;
}

export interface ProductRecommendationResult {
  recommendations: ProductRecommendation[];
  maxBudget?: number;
  category?: string;
}

const CATEGORY_KEYWORDS: Array<{ category: string; label: string; words: string[] }> = [
  { category: 'Mountain', label: 'montaña', words: ['montana', 'mtb', 'mountain', 'trocha', 'sendero'] },
  { category: 'Road', label: 'ruta', words: ['carretera', 'ruta', 'road', 'velocidad'] },
  { category: 'Electric', label: 'eléctrica', words: ['electrica', 'electrico', 'ebike', 'motor', 'bateria'] },
  { category: 'Urban', label: 'urbana', words: ['urbana', 'urbano', 'ciudad', 'diario', 'trabajo'] },
  { category: 'Accessories', label: 'accesorios', words: ['accesorio', 'accesorios', 'casco', 'luz', 'luces', 'candado'] },
  { category: 'Clothing', label: 'indumentaria', words: ['ropa', 'jersey', 'maillot', 'guantes', 'indumentaria'] },
  { category: 'Components', label: 'componentes', words: ['componente', 'componentes', 'repuesto', 'repuestos', 'freno', 'frenos', 'llanta'] },
];

const STOP_WORDS = new Set([
  'de', 'del', 'el', 'la', 'las', 'los', 'un', 'una', 'unos', 'unas', 'para', 'por', 'con', 'sin',
  'que', 'quiero', 'busco', 'necesito', 'me', 'mi', 'tu', 'es', 'en', 'y', 'o', 'a', 'al', 'se',
  'hay', 'tienen', 'tiene', 'cual', 'cuales', 'como', 'recomienda', 'recomiendas', 'recomendar',
  'mejor', 'buena', 'bueno', 'opcion', 'opciones', 'menos', 'maximo', 'hasta', 'presupuesto',
  'millon', 'millones', 'mil', 'pesos', 'cop', 'bicicleta', 'bicicletas', 'bici', 'bicis',
]);

/** Extrae un tope de presupuesto en pesos de frases como "menos de 3 millones" o "hasta 2.500.000". */
export function parseBudget(question: string): number | undefined {
  const text = normalizeSearchText(question).replace(/\s+/g, ' ');
  const raw = question.toLowerCase();

  const millones = text.match(/(\d+(?:[.,]\d+)?)\s*(?:millon|millones)\b/);
  if (millones) {
    const value = Number(millones[1].replace(',', '.'));
    if (Number.isFinite(value) && value > 0) return Math.round(value * 1_000_000);
  }

  const miles = text.match(/(\d+(?:[.,]\d+)?)\s*(?:mil|k)\b/);
  if (miles) {
    const value = Number(miles[1].replace(',', '.'));
    if (Number.isFinite(value) && value > 0) return Math.round(value * 1_000);
  }

  const full = raw.match(/\$?\s*(\d{1,3}(?:[.,]\d{3}){1,3}|\d{5,9})/);
  if (full) {
    const value = Number(full[1].replace(/[.,]/g, ''));
    if (Number.isFinite(value) && value >= 10_000) return value;
  }
  return undefined;
}

function detectCategory(normalizedQuestion: string): { category: string; label: string } | undefined {
  const tokens = new Set(normalizedQuestion.split(' '));
  for (const entry of CATEGORY_KEYWORDS) {
    if (entry.words.some((word) => tokens.has(word))) return { category: entry.category, label: entry.label };
  }
  return undefined;
}

/** Recomienda productos del catálogo según palabras clave, categoría y presupuesto de la pregunta. */
export function getProductRecommendations(products: Product[], question: string): ProductRecommendationResult {
  const normalizedQuestion = normalizeSearchText(question);
  const maxBudget = parseBudget(question);
  const detected = detectCategory(normalizedQuestion);
  const wantsCheap = /\b(?:barata|barato|economica|economico|accesible)\b/.test(normalizedQuestion);
  const wantsPremium = /\b(?:premium|gama alta|lujo|top)\b/.test(normalizedQuestion);
  const keywords = normalizedQuestion
    .split(' ')
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word) && !/^\d+$/.test(word));

  const available = products.filter((p) => p.active !== false && p.stock > 0);

  const scored: ProductRecommendation[] = [];
  for (const product of available) {
    if (maxBudget !== undefined && product.price > maxBudget) continue;
    if (detected && product.category !== detected.category) continue;

    const haystack = normalizeSearchText(
      [product.name, product.brand, product.category, product.description, ...Object.values(product.specs ?? {})].join(' '),
    );
    let score = 0;
    const matched: string[] = [];
    for (const word of keywords) {
      if (haystack.includes(word)) {
        score += normalizeSearchText(product.name).includes(word) ? 3 : 1;
        matched.push(word);
      }
    }
    if (detected) score += 5;
    if (maxBudget !== undefined) score += 2;
    if (score === 0 && !wantsCheap && !wantsPremium && !detected && maxBudget === undefined) continue;

    const reasons: string[] = [];
    if (detected) reasons.push(`es de la categoría ${detected.label}`);
    if (maxBudget !== undefined) reasons.push(`cuesta ${formatCOP(product.price)}, dentro de tu presupuesto`);
    if (matched.length > 0 && !detected) reasons.push(`coincide con "${matched.slice(0, 2).join(' ')}"`);
    if (reasons.length === 0) reasons.push(wantsCheap ? 'es una de las opciones más accesibles' : 'es una opción destacada del catálogo');

    const reason = reasons[0].charAt(0).toUpperCase() + reasons.join(' y ').slice(1);
    scored.push({ product, reason, score });
  }

  scored.sort((a, b) => {
    if (wantsCheap) return a.product.price - b.product.price || b.score - a.score;
    if (wantsPremium) return b.product.price - a.product.price || b.score - a.score;
    return b.score - a.score || (b.product.rating ?? 0) - (a.product.rating ?? 0);
  });

  return { recommendations: scored.slice(0, 5), maxBudget, category: detected?.category };
}
