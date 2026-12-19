// src/services/fx.service.ts
// Obtém a cotação de mercado USD/BRL (com cache curto) para calcular
// o preço efetivo em R$/USDG e o spread real da operação.

import { config } from '../config/config';
import { logger } from '../utils/logger';

export interface MarketFxQuote {
  usdBrl: number;
  source: string;
  fetchedAt: string;
}

const CACHE_TTL_MS = 60_000;
let cachedQuote: MarketFxQuote | null = null;
let cachedAtMs = 0;

/**
 * Calcula quantos reais (DEPIX) estão sendo pagos por 1 USDG líquido.
 */
export function calcEffectiveBrlPerUsd(
  sourceAmountBrl: number,
  netUsdAmount: number,
): number | null {
  if (!isFinite(sourceAmountBrl) || !isFinite(netUsdAmount) || sourceAmountBrl <= 0 || netUsdAmount <= 0) {
    return null;
  }
  return parseFloat((sourceAmountBrl / netUsdAmount).toFixed(4));
}

/**
 * Calcula o spread percentual do preço efetivo em relação ao dólar de mercado.
 * Exemplo: efetivo R$ 5,35 vs mercado R$ 5,25 → +1.9048%.
 */
export function calcSpreadVsMarketPct(
  effectiveBrlPerUsd: number,
  marketUsdBrl: number,
): number | null {
  if (
    !isFinite(effectiveBrlPerUsd) ||
    !isFinite(marketUsdBrl) ||
    effectiveBrlPerUsd <= 0 ||
    marketUsdBrl <= 0
  ) {
    return null;
  }
  return parseFloat((((effectiveBrlPerUsd - marketUsdBrl) / marketUsdBrl) * 100).toFixed(2));
}

async function fetchWithTimeout(url: string, timeoutMs = 5000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAwesomeApiUsdBrl(): Promise<MarketFxQuote | null> {
  try {
    const res = await fetchWithTimeout('https://economia.awesomeapi.com.br/json/last/USD-BRL');
    if (!res.ok) return null;
    const data = (await res.json()) as { USDBRL?: { bid?: string; ask?: string } };
    const bid = parseFloat(data.USDBRL?.bid ?? '');
    if (!isFinite(bid) || bid <= 0) return null;
    return {
      usdBrl: bid,
      source: 'AwesomeAPI',
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function fetchCoinGeckoUsdtBrl(): Promise<MarketFxQuote | null> {
  try {
    const res = await fetchWithTimeout(
      'https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=brl',
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { tether?: { brl?: number } };
    const brl = data.tether?.brl;
    if (typeof brl !== 'number' || !isFinite(brl) || brl <= 0) return null;
    return {
      usdBrl: brl,
      source: 'CoinGecko (USDT/BRL)',
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/**
 * Retorna a cotação USD/BRL de mercado (com cache de 60s).
 * Em MOCK_MODE retorna um valor simulado realista para não depender de rede em testes.
 */
export async function getMarketUsdBrl(): Promise<MarketFxQuote | null> {
  if (config.mockMode || process.env['VITEST'] === 'true') {
    return {
      usdBrl: 5.25,
      source: 'Mock',
      fetchedAt: new Date().toISOString(),
    };
  }

  const now = Date.now();
  if (cachedQuote && now - cachedAtMs < CACHE_TTL_MS) {
    return cachedQuote;
  }

  const quote = (await fetchAwesomeApiUsdBrl()) ?? (await fetchCoinGeckoUsdtBrl());
  if (quote) {
    cachedQuote = quote;
    cachedAtMs = now;
    return quote;
  }

  logger.warn('[FX] Não foi possível obter cotação USD/BRL de mercado');
  return cachedQuote;
}
