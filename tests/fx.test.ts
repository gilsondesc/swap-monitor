import { describe, it, expect } from 'vitest';
import {
  calcEffectiveBrlPerUsd,
  calcSpreadVsMarketPct,
  getMarketUsdBrl,
} from '../src/services/fx.service';

describe('FX Service (R$/USDG e Spread)', () => {
  it('calcula corretamente o preço efetivo em R$ por USDG', () => {
    const brl = calcEffectiveBrlPerUsd(1000, 187.5);
    expect(brl).toBeCloseTo(5.3333, 4);
  });

  it('calcula o spread percentual em relação ao dólar de mercado', () => {
    const spread = calcSpreadVsMarketPct(5.3333, 5.25);
    expect(spread).toBeCloseTo(1.59, 2);
  });

  it('retorna null para entradas inválidas', () => {
    expect(calcEffectiveBrlPerUsd(0, 100)).toBeNull();
    expect(calcEffectiveBrlPerUsd(1000, 0)).toBeNull();
    expect(calcSpreadVsMarketPct(5.3, 0)).toBeNull();
  });

  it('retorna cotação simulada em MOCK_MODE', async () => {
    const fx = await getMarketUsdBrl();
    expect(fx).not.toBeNull();
    expect(fx!.usdBrl).toBeGreaterThan(0);
  });
});
