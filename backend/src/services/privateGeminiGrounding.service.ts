import { initialProducts } from '../../../frontend/src/data';
import { getProductRecommendations } from '../../../frontend/src/utils/productIntelligence';
import { containsPersonalDataText, containsPromptInjectionText, PERSONAL_DATA_ERROR_MESSAGE } from '../../../frontend/src/utils/promptSafety';
import type { Product } from '../../../frontend/src/types';

type DemoUser = { id: string; role: string; active?: number | boolean } | null;
type DemoEnv = {
  DB?: DemoDB;
  GEMINI_API_KEY?: string;
  GEMINI_DEMO_API_KEY?: string;
  TUKI_DEPLOYMENT_STAGE?: string;
  GEMINI_DEMO_ENABLED?: string;
};

interface DemoStatement {
  bind(...args: unknown[]): DemoStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } } | unknown>;
}
interface DemoDB {
  prepare(sql: string): DemoStatement;
}
interface BikeRow {
  id: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  description?: string;
  specs_json?: string;
  image_url?: string;
  stock?: number;
  active?: number;
}

const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
] as const;

const BIKE_CATEGORIES = new Set([
  'mountain', 'mtb', 'montana', 'road', 'carretera', 'ruta', 'urban', 'urbana',
  'electric', 'electrica', 'e-bike', 'bike', 'bicycle', 'bicicleta', 'accessories', 'accesorios',
]);

const SYSTEM_INSTRUCTION = [
  'Eres el asesor experto de TUKI BIKES, la tienda de bicicletas y accesorios de este sitio web.',
  'Responde siempre en español de forma clara, completa y útil.',
  'REGLAS DE RESPUESTA:',
  '1) Si el usuario pregunta por productos disponibles en TUKI BIKES, usa los datos de catalogContext (precios en COP, stock y especificaciones) y menciona los productos recomendados por su nombre exacto (por ejemplo: "Neuron CF 7", "Marlin 7", "Treadwell 2", "Allez Sport", "Powerfly 4", "Domane AL 2", "RadRunner 3+", "Casco Aether MIPS", "Cubierta Minion DHF 29\\"", "Kit de Protección MTB Pro") para que el sistema muestre sus tarjetas interactivas debajo de tu respuesta.',
  '2) Si el usuario pregunta por algo que NO está en el catálogo de TUKI BIKES (por ejemplo: otros modelos o marcas de bicicletas, repuestos, componentes, comparativas, datos técnicos, peso, geometría, mantenimiento o especificaciones que no aparecen en la ficha del catálogo), BUSCA EN INTERNET con Google Search y suministra toda esa información faltante de forma completa y precisa.',
  '3) Cuando respondas sobre un producto que no está en el catálogo de TUKI BIKES, entrega primero toda la información buscada en internet y, si hay alguna alternativa parecida dentro de catalogContext, menciónala al final como opción disponible en TUKI BIKES.',
  '4) NO incluyas enlaces externos ni URLs (http://, https://, www.) en el texto; entrega únicamente la información clara.',
].join(' ');

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      pragma: 'no-cache',
      'x-content-type-options': 'nosniff',
    },
  });
}

function usableApiKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length >= 20 &&
    value.trim().length <= 256 &&
    !/\s/.test(value.trim()) &&
    !/REPLACE_WITH|YOUR[_-]?API|PLACEHOLDER|STATIC_MOCK|NO_PROVIDER_CALLS/i.test(value)
  );
}

function resolveApiKey(env: DemoEnv): string | null {
  const key = env.GEMINI_API_KEY?.trim() || env.GEMINI_DEMO_API_KEY?.trim();
  return usableApiKey(key) ? key : null;
}

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

function isBikeCategory(value: string) {
  return BIKE_CATEGORIES.has(normalize(value).trim());
}

function cleanCatalogText(value: unknown, max: number) {
  if (typeof value !== 'string') return '';
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text || containsPersonalDataText(text) || containsPromptInjectionText(text)) return '';
  return text.replace(/[<>]/g, '').slice(0, max);
}

function safeSpecs(value: unknown): Record<string, string> {
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const pairs = Object.entries(parsed as Record<string, unknown>)
    .slice(0, 6)
    .flatMap(([key, item]) => {
      const safeKey = cleanCatalogText(key, 48);
      const safeValue = cleanCatalogText(
        typeof item === 'string' || typeof item === 'number' ? String(item) : '',
        96,
      );
      return safeKey && safeValue ? [[safeKey, safeValue]] : [];
    });
  return Object.fromEntries(pairs);
}

function minimalProductContext(product: Product) {
  return {
    id: cleanCatalogText(product.id, 40),
    name: cleanCatalogText(product.name, 120),
    brand: cleanCatalogText(product.brand, 72),
    category: cleanCatalogText(product.category, 48),
    priceCOP: Number(product.price),
    stock: Number(product.stock),
    description: cleanCatalogText(product.description, 320),
    specs: safeSpecs(product.specs),
  };
}

function stripExternalUrls(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|www\.)[^)]+\)/gi, '$1')
    .replace(/\bhttps?:\/\/[^\s)>\]"']+/gi, '')
    .replace(/\bwww\.[^\s)>\]"']+/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function selectProductCardsForAnswer(
  catalogProducts: Product[],
  question: string,
  answerText: string,
  currentProduct?: Product,
) {
  const normalizedAnswer = normalize(answerText);
  const normalizedQuestion = normalize(question);
  const localRecs = getProductRecommendations(catalogProducts, question);
  const reasonById = new Map(
    localRecs.recommendations.map(({ product, reason }) => [product.id, reason]),
  );

  const mentionedInAnswer: Array<{ product: Product; index: number }> = [];
  for (const product of catalogProducts) {
    const normName = normalize(product.name);
    const normFull = normalize(`${product.brand} ${product.name}`);
    const idxName = normalizedAnswer.indexOf(normName);
    const idxFull = normalizedAnswer.indexOf(normFull);
    const idx = idxFull >= 0 ? idxFull : idxName;
    if (idx >= 0) {
      mentionedInAnswer.push({ product, index: idx });
    }
  }
  mentionedInAnswer.sort((a, b) => a.index - b.index);

  let selectedProducts: Product[] = mentionedInAnswer.map((m) => m.product);
  const asksForCatalogRecommendation =
    /\b(?:catalogo|sitio web|pagina|tienda|opciones|recomienda|recomendar|barata|barato|tienen|hay en tuki)\b/.test(
      normalizedQuestion,
    );

  if (currentProduct) {
    const othersMentioned = selectedProducts.filter((p) => p.id !== currentProduct.id);
    if (othersMentioned.length > 0) {
      selectedProducts = othersMentioned.slice(0, 3);
    } else if (asksForCatalogRecommendation && localRecs.recommendations.length > 0) {
      selectedProducts = localRecs.recommendations.map((r) => r.product).slice(0, 3);
    } else if (selectedProducts.length > 0) {
      selectedProducts = selectedProducts.slice(0, 3);
    }
  } else {
    if (selectedProducts.length > 0) {
      selectedProducts = selectedProducts.slice(0, 3);
    } else if (asksForCatalogRecommendation && localRecs.recommendations.length > 0) {
      selectedProducts = localRecs.recommendations.slice(0, 3).map((r) => r.product);
    }
  }

  return selectedProducts.map((product) => {
    const fallbackFeature = Object.entries(product.specs)[0];
    const featureText = fallbackFeature
      ? `incluye ${fallbackFeature[0].toLowerCase()} ${fallbackFeature[1]}`
      : product.description.slice(0, 80);
    const reason =
      reasonById.get(product.id) ||
      `Opción de ${product.category.toLowerCase()} en TUKI BIKES, ${featureText}`;
    return {
      productId: product.id,
      name: product.name,
      price: Number(product.price),
      imageUrl: product.imageUrl,
      detailPath: `/products/${encodeURIComponent(product.id)}`,
      reason: cleanCatalogText(reason, 300) || 'Disponible en el catálogo de TUKI BIKES',
    };
  });
}

async function loadCatalogProducts(db?: DemoDB): Promise<Product[]> {
  if (db) {
    try {
      const result = await db
        .prepare(
          'SELECT id,name,brand,category,price,description,specs_json,image_url,stock,active FROM products WHERE active=1 AND stock>0 ORDER BY id',
        )
        .all<BikeRow>();
      if (result.results && result.results.length > 0) {
        const mapped = result.results
          .filter((row) => isBikeCategory(row.category))
          .map(
            (row) =>
              ({
                id: row.id,
                name: cleanCatalogText(row.name, 120),
                brand: cleanCatalogText(row.brand, 72),
                category: cleanCatalogText(row.category, 48) as Product['category'],
                price: Number(row.price),
                description: cleanCatalogText(row.description, 320),
                specs: safeSpecs(row.specs_json),
                imageUrl: row.image_url || `/catalog/${row.id}.webp`,
                stock: Number(row.stock || 0),
                active: true,
                sold: 0,
                rating: 4.7,
                reviews: 0,
              }) satisfies Product,
          );
        if (mapped.length > 0) return mapped;
      }
    } catch {
      // Fallback to initialProducts if D1 is not initialized
    }
  }
  return initialProducts.filter((p) => p.active && p.stock > 0 && isBikeCategory(p.category));
}

export async function privateGeminiDemoStatus(_req: Request, env: DemoEnv, _db?: DemoDB, _user?: DemoUser) {
  const configured = resolveApiKey(env) !== null;
  return json({
    enabled: true,
    configured,
    provider: 'gemini',
    model: GEMINI_MODELS[0],
    mode: configured ? 'active' : 'unconfigured',
  });
}

export async function privateGeminiGroundingRoute(
  req: Request,
  env: DemoEnv,
  db?: DemoDB,
  _user?: DemoUser,
) {
  const route = new URL(req.url).pathname;
  if (!['/api/ai/product-chat', '/api/ai/advisor'].includes(route)) {
    return json({ kind: 'unavailable', error: 'Ruta no encontrada.' }, 404);
  }
  if (req.method !== 'POST') {
    return json({ kind: 'unavailable', error: 'Método no permitido.' }, 405);
  }

  let input: Record<string, unknown>;
  try {
    const raw = await req.text();
    input = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return json({ kind: 'abstention', error: 'Solicitud JSON inválida.' }, 400);
  }

  if (input.adultConfirmed !== true) {
    return json(
      { kind: 'abstention', error: 'Debes confirmar que tienes 18 años o más antes de usar el chat.' },
      400,
    );
  }

  const rawMessage = typeof input.message === 'string' ? input.message.trim() : '';
  if (!rawMessage || rawMessage.length > 500) {
    return json({ kind: 'abstention', error: 'Ingresa una pregunta válida de hasta 500 caracteres.' }, 400);
  }

  if (containsPersonalDataText(rawMessage)) {
    return json({ kind: 'abstention', error: PERSONAL_DATA_ERROR_MESSAGE }, 400);
  }

  if (containsPromptInjectionText(rawMessage)) {
    return json({
      kind: 'abstention',
      error: 'Este asistente solo responde consultas sobre bicicletas y productos del catálogo de TUKI BIKES.',
    });
  }

  const allCatalogProducts = await loadCatalogProducts(db);
  const isProductChat = route === '/api/ai/product-chat';
  let currentProduct: Product | undefined;

  if (isProductChat) {
    const productId = typeof input.productId === 'string' ? input.productId.trim() : '';
    currentProduct = allCatalogProducts.find((p) => p.id === productId);
    if (!currentProduct) {
      return json({ kind: 'abstention', error: 'Producto no disponible en el catálogo.' }, 404);
    }
  }

  const apiKey = resolveApiKey(env);
  if (!apiKey) {
    return json({ kind: 'unconfigured', error: 'Chat no configurado' }, 200);
  }

  const promptPayload = JSON.stringify({
    currentQuestion: rawMessage,
    ...(currentProduct ? { currentProduct: minimalProductContext(currentProduct) } : {}),
    catalogContext: allCatalogProducts.map(minimalProductContext),
  });

  const callConfigs: Array<{ modelName: string; useSearch: boolean }> = [
    { modelName: 'gemini-2.5-flash', useSearch: true },
    { modelName: 'gemini-2.5-flash', useSearch: false },
    { modelName: 'gemini-3.1-flash-lite', useSearch: false },
    { modelName: 'gemini-flash-latest', useSearch: false },
  ];

  let text = '';
  let lastStatus = 500;

  for (const { modelName, useSearch } of callConfigs) {
    try {
      const requestBody = {
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
        contents: [{ role: 'user', parts: [{ text: promptPayload }] }],
        ...(useSearch ? { tools: [{ google_search: {} }] } : {}),
        generationConfig: { temperature: 0.2, maxOutputTokens: 900 },
      };

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        lastStatus = response.status;
        continue;
      }

      const data = (await response.json()) as any;
      const parts = data?.candidates?.[0]?.content?.parts ?? [];
      const visible: string[] = [];
      for (const part of parts) {
        if (part?.thought === true) continue;
        if (typeof part?.text === 'string') visible.push(part.text);
      }
      const cleanText = stripExternalUrls(visible.join(''));
      if (cleanText) {
        text = cleanText;
        break;
      }
    } catch {
      // Try next model in fallback list
    }
  }

  if (!text) {
    return json(
      {
        kind: 'grounding_unavailable',
        error: 'No se pudo completar la consulta en este momento. Inténtalo de nuevo.',
        diagnosticCode: lastStatus === 429 ? 'GEMINI_HTTP_429' : 'GEMINI_UPSTREAM_FAILURE',
      },
      500,
    );
  }

  const cards = selectProductCardsForAnswer(allCatalogProducts, rawMessage, text, currentProduct);
  const recommendations = cards.map((card) => ({
    productId: card.productId,
    reason: card.reason,
    matchScore: 0,
  }));

  return json({
    contractVersion: 3,
    kind: 'gemini',
    type: cards.length ? 'recommendation' : 'question',
    answerText: text,
    recommendations,
    cards,
    source: 'gemini',
  });
}
