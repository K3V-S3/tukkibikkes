import type { Product } from '../types';

const SEARCH_ALIASES: Record<string, string> = {
  bike: 'bicicleta',
  bici: 'bicicleta',
  bicicletas: 'bicicleta',
  bicis: 'bicicleta',
  mtb: 'montana',
  mountain: 'montana',
  carretera: 'carretera',
  road: 'carretera',
  ruta: 'carretera',
  electric: 'electrica',
  electrico: 'electrica',
  electricas: 'electrica',
  electricos: 'electrica',
  ebike: 'electrica',
  urbana: 'urbana',
  urban: 'urbana',
  urbano: 'urbana',
  ciudad: 'urbana',
  accessories: 'accesorios',
  accesorio: 'accesorios',
  clothing: 'indumentaria',
  ropa: 'indumentaria',
  components: 'componentes',
  componente: 'componentes',
  repuesto: 'componentes',
  repuestos: 'componentes',
};

const IGNORED_SEARCH_WORDS = new Set(['de', 'del', 'el', 'la', 'las', 'los', 'para']);
const BICYCLE_CATEGORIES = new Set(['Mountain', 'Road', 'Electric', 'Urban']);

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function searchTokens(value: string): string[] {
  const normalized = normalizeSearchText(value).replace(/\be bike\b/g, 'ebike');
  if (!normalized) return [];

  return normalized
    .split(' ')
    .filter(token => !IGNORED_SEARCH_WORDS.has(token))
    .map(token => SEARCH_ALIASES[token] ?? token);
}

function editDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + substitutionCost,
      );
    }
    previous.splice(0, previous.length, ...current);
  }

  return previous[right.length];
}

function tokenMatches(queryToken: string, candidateToken: string): boolean {
  if (candidateToken.includes(queryToken) || queryToken.includes(candidateToken)) return true;

  const shortestLength = Math.min(queryToken.length, candidateToken.length);
  if (shortestLength < 4) return false;

  const allowedDistance = shortestLength >= 8 ? 2 : 1;
  return editDistance(queryToken, candidateToken) <= allowedDistance;
}

export function matchesSearch(query: string, values: string[]): boolean {
  const queryTokens = searchTokens(query);
  if (queryTokens.length === 0) return true;

  const candidateTokens = values.flatMap(searchTokens);
  return queryTokens.every(queryToken =>
    candidateTokens.some(candidateToken => tokenMatches(queryToken, candidateToken)),
  );
}

export function matchesProductSearch(product: Product, query: string): boolean {
  const searchableValues = [product.name, product.brand, product.category, product.material || ''];
  if (BICYCLE_CATEGORIES.has(product.category)) searchableValues.push('bicicleta');
  return matchesSearch(query, searchableValues);
}
