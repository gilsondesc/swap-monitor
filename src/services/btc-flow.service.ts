// src/services/btc-flow.service.ts
// Monitora taxas da mempool Bitcoin (mempool.space), preço BTC na OKX e FX USD/BRL
// para avaliar o fluxo: DEPIX -> L-BTC (SideSwap) -> Peg-Out BTC -> OKX.

import { config } from '../config/config';
import { logger } from '../utils/logger';
import {
  calcEffectiveBrlPerUsd,
  calcSpreadVsMarketPct,
  getMarketUsdBrl,
} from './fx.service';

export interface MempoolFees {
  fastestFee: number;
  halfHourFee: number;
  hourFee: number;
  economyFee: number;
  minimumFee: number;
}

export interface OkxBtcRates {
  btcUsdt: number;
  btcBrl: number | null;
}

export interface MempoolClassification {
  status: 'barata' | 'moderada' | 'cara';
  label: string;
  emoji: string;
}

export interface BtcFlowSnapshot {
  mempool: MempoolFees | null;
  mempoolStatus: MempoolClassification | null;
  okx: OkxBtcRates | null;
  usdBrl: number | null;
  fxSource: string | null;
  bestWindowHint: string;
  fetchedAt: string;
}

export interface SideSwapPegOutEvaluation {
  sentDepix: number;
  netBtcReceived: number;
  usdReceived: number;
  effectiveBrlPerUsd: number;
  marketUsdBrl: number;
  spreadVsMarketPct: number;
  verdict: 'otimo' | 'normal' | 'caro';
  verdictLabel: string;
  verdictEmoji: string;
  mempoolStatus: MempoolClassification | null;
}

const CACHE_TTL_MS = 60_000;
let cachedSnapshot: BtcFlowSnapshot | null = null;
let cachedAtMs = 0;

export function classifyMempoolFee(fastestFeeSatVb: number): MempoolClassification {
  if (fastestFeeSatVb <= 5) {
    return { status: 'barata', label: 'Barata (ideal para Peg-Out)', emoji: '🟢' };
  }
  if (fastestFeeSatVb <= 20) {
    return { status: 'moderada', label: 'Moderada', emoji: '🟡' };
  }
  return { status: 'cara', label: 'Cara (mempool congestionada)', emoji: '🔴' };
}

export function evaluateSideSwapPegOut(params: {
  sentDepix: number;
  netBtcReceived: number;
  btcUsdt: number;
  marketUsdBrl: number;
  fastestFeeSatVb?: number | null;
}): SideSwapPegOutEvaluation | null {
  const { sentDepix, netBtcReceived, btcUsdt, marketUsdBrl, fastestFeeSatVb } = params;
  if (
    !isFinite(sentDepix) || sentDepix <= 0 ||
    !isFinite(netBtcReceived) || netBtcReceived <= 0 ||
    !isFinite(btcUsdt) || btcUsdt <= 0 ||
    !isFinite(marketUsdBrl) || marketUsdBrl <= 0
  ) {
    return null;
  }

  const usdReceived = parseFloat((netBtcReceived * btcUsdt).toFixed(4));
  const effectiveBrlPerUsd = calcEffectiveBrlPerUsd(sentDepix, usdReceived);
  if (effectiveBrlPerUsd === null) return null;

  const spreadVsMarketPct = calcSpreadVsMarketPct(effectiveBrlPerUsd, marketUsdBrl);
  if (spreadVsMarketPct === null) return null;

  let verdict: SideSwapPegOutEvaluation['verdict'];
  let verdictLabel: string;
  let verdictEmoji: string;

  if (spreadVsMarketPct <= 2.0) {
    verdict = 'otimo';
    verdictLabel = 'Ótimo momento';
    verdictEmoji = '🟢';
  } else if (spreadVsMarketPct <= 3.0) {
    verdict = 'normal';
    verdictLabel = 'Normal';
    verdictEmoji = '🟡';
  } else {
    verdict = 'caro';
    verdictLabel = 'Caro (aguardar melhor spread/mempool)';
    verdictEmoji = '🔴';
  }

  const mempoolStatus =
    typeof fastestFeeSatVb === 'number' && isFinite(fastestFeeSatVb) && fastestFeeSatVb >= 0
      ? classifyMempoolFee(fastestFeeSatVb)
      : null;

  return {
    sentDepix,
    netBtcReceived,
    usdReceived,
    effectiveBrlPerUsd,
    marketUsdBrl,
    spreadVsMarketPct,
    verdict,
    verdictLabel,
    verdictEmoji,
    mempoolStatus,
  };
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMempoolFees(): Promise<MempoolFees | null> {
  const data = await fetchJsonWithTimeout<Partial<MempoolFees>>(
    'https://mempool.space/api/v1/fees/recommended',
  );
  if (
    !data ||
    typeof data.fastestFee !== 'number' ||
    typeof data.halfHourFee !== 'number' ||
    typeof data.hourFee !== 'number'
  ) {
    return null;
  }
  return {
    fastestFee: data.fastestFee,
    halfHourFee: data.halfHourFee,
    hourFee: data.hourFee,
    economyFee: typeof data.economyFee === 'number' ? data.economyFee : data.hourFee,
    minimumFee: typeof data.minimumFee === 'number' ? data.minimumFee : 1,
  };
}

async function fetchOkxTickerLast(instId: string): Promise<number | null> {
  const data = await fetchJsonWithTimeout<{ data?: Array<{ last?: string }> }>(
    `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(instId)}`,
  );
  const val = parseFloat(data?.data?.[0]?.last ?? '');
  return isFinite(val) && val > 0 ? val : null;
}

export async function getBtcFlowSnapshot(forceRefresh = false): Promise<BtcFlowSnapshot> {
  if (config.mockMode || process.env['VITEST'] === 'true') {
    const mempool: MempoolFees = {
      fastestFee: 2,
      halfHourFee: 2,
      hourFee: 1,
      economyFee: 1,
      minimumFee: 1,
    };
    return {
      mempool,
      mempoolStatus: classifyMempoolFee(mempool.fastestFee),
      okx: { btcUsdt: 50000, btcBrl: 265000 },
      usdBrl: 5.25,
      fxSource: 'Mock',
      bestWindowHint: 'Madrugada (22h–09h BRT) e fins de semana costumam ter menor taxa on-chain; dias úteis (10h–18h) têm book mais líquido na SideSwap.',
      fetchedAt: new Date().toISOString(),
    };
  }

  const now = Date.now();
  if (!forceRefresh && cachedSnapshot && now - cachedAtMs < CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  const [mempool, btcUsdt, btcBrl, fx] = await Promise.all([
    fetchMempoolFees(),
    fetchOkxTickerLast('BTC-USDT'),
    fetchOkxTickerLast('BTC-BRL'),
    getMarketUsdBrl(),
  ]);

  if (!mempool) logger.warn('[BTC-FLOW] Não foi possível obter taxas da mempool.space');
  if (!btcUsdt) logger.warn('[BTC-FLOW] Não foi possível obter BTC-USDT da OKX');

  const snapshot: BtcFlowSnapshot = {
    mempool,
    mempoolStatus: mempool ? classifyMempoolFee(mempool.fastestFee) : null,
    okx: btcUsdt !== null ? { btcUsdt, btcBrl } : null,
    usdBrl: fx?.usdBrl ?? null,
    fxSource: fx?.source ?? null,
    bestWindowHint: 'Madrugada (22h–09h BRT) e fins de semana costumam ter menor taxa on-chain; dias úteis (10h–18h) têm book mais líquido na SideSwap.',
    fetchedAt: new Date().toISOString(),
  };

  cachedSnapshot = snapshot;
  cachedAtMs = now;
  return snapshot;
}
