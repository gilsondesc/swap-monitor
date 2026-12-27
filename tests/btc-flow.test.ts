// tests/btc-flow.test.ts
import { describe, it, expect } from 'vitest';
import {
  classifyMempoolFee,
  evaluateSideSwapPegOut,
  getBtcFlowSnapshot,
} from '../src/services/btc-flow.service';

describe('btc-flow.service', () => {
  it('classifica taxa da mempool corretamente', () => {
    expect(classifyMempoolFee(1).status).toBe('barata');
    expect(classifyMempoolFee(5).status).toBe('barata');
    expect(classifyMempoolFee(12).status).toBe('moderada');
    expect(classifyMempoolFee(25).status).toBe('cara');
  });

  it('avalia fluxo SideSwap -> OKX como ótimo quando spread <= 2%', () => {
    // 1000 DEPIX -> 0.00375 BTC * 50000 = 187.5 USD -> 5.3333 BRL/USD vs 5.25 (+1.59%)
    const res = evaluateSideSwapPegOut({
      sentDepix: 1000,
      netBtcReceived: 0.00375,
      btcUsdt: 50000,
      marketUsdBrl: 5.25,
      fastestFeeSatVb: 2,
    });
    expect(res).not.toBeNull();
    expect(res!.verdict).toBe('otimo');
    expect(res!.spreadVsMarketPct).toBeLessThanOrEqual(2.0);
    expect(res!.mempoolStatus?.status).toBe('barata');
  });

  it('avalia fluxo SideSwap -> OKX como normal entre 2% e 3%', () => {
    // 1000 DEPIX -> 0.003715 BTC * 50000 = 185.75 USD -> 5.3836 BRL/USD vs 5.25 (+2.54%)
    const res = evaluateSideSwapPegOut({
      sentDepix: 1000,
      netBtcReceived: 0.003715,
      btcUsdt: 50000,
      marketUsdBrl: 5.25,
      fastestFeeSatVb: 10,
    });
    expect(res).not.toBeNull();
    expect(res!.verdict).toBe('normal');
    expect(res!.mempoolStatus?.status).toBe('moderada');
  });

  it('avalia fluxo SideSwap -> OKX como caro quando spread > 3%', () => {
    // 1000 DEPIX -> 0.0036 BTC * 50000 = 180 USD -> 5.5556 BRL/USD vs 5.25 (+5.82%)
    const res = evaluateSideSwapPegOut({
      sentDepix: 1000,
      netBtcReceived: 0.0036,
      btcUsdt: 50000,
      marketUsdBrl: 5.25,
      fastestFeeSatVb: 35,
    });
    expect(res).not.toBeNull();
    expect(res!.verdict).toBe('caro');
    expect(res!.mempoolStatus?.status).toBe('cara');
  });

  it('retorna null para entradas inválidas', () => {
    expect(
      evaluateSideSwapPegOut({
        sentDepix: 0,
        netBtcReceived: 0.001,
        btcUsdt: 50000,
        marketUsdBrl: 5.25,
      }),
    ).toBeNull();
  });

  it('getBtcFlowSnapshot retorna dados determinísticos em modo teste', async () => {
    const snap = await getBtcFlowSnapshot();
    expect(snap.mempool?.fastestFee).toBeTypeOf('number');
    expect(snap.okx?.btcUsdt).toBeGreaterThan(0);
    expect(snap.usdBrl).toBeGreaterThan(0);
  });
});
