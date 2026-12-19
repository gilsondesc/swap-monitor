// src/api/routes/comparison.ts
import { Router } from 'express';
import { config } from '../../config/config';
import { getAllActiveRoutesStats, getAllProvidersStats } from '../../services/statistics.service';
import { compareBestRoute, compareBestProvider } from '../../services/comparison.service';
import { calculateScore } from '../../services/scoring.service';
import {
  getMarketUsdBrl,
  calcEffectiveBrlPerUsd,
  calcSpreadVsMarketPct,
} from '../../services/fx.service';

const router = Router();

router.get('/', async (_req, res) => {
  const routes = getAllActiveRoutesStats();
  const routeComparison = compareBestRoute(routes);
  const fx = await getMarketUsdBrl();
  const usdBrl = fx?.usdBrl ?? null;

  const enrichedRoutes = routes.map((r) => {
    const netAmount = r.net_quoted_amount ?? r.latest_quoted_amount;
    const effectiveBrl = netAmount !== null ? calcEffectiveBrlPerUsd(config.monitorAmount, netAmount) : null;
    const spreadPct = effectiveBrl !== null && usdBrl !== null
      ? calcSpreadVsMarketPct(effectiveBrl, usdBrl)
      : null;

    if (r.latest_quoted_amount === null) {
      return { ...r, score: null, effective_brl_per_usdg: null, spread_vs_usd_pct: null };
    }
    const scoreResult = calculateScore(
      r.latest_quoted_amount,
      r.average_1h,
      r.average_6h,
      r.average_24h,
      r.best_24h,
    );
    return {
      ...r,
      score: scoreResult,
      effective_brl_per_usdg: effectiveBrl,
      spread_vs_usd_pct: spreadPct,
    };
  });

  // Mantido para compatibilidade com qualquer cliente legado
  const providers = ['sideshift', 'deflow'];
  const providerStats = getAllProvidersStats(providers);
  const providerComparison = compareBestProvider(providerStats);
  const enrichedProviders = providerStats.map((s) => {
    if (s.latest_quoted_amount === null) return { ...s, score: null };
    const scoreResult = calculateScore(
      s.latest_quoted_amount,
      s.average_1h,
      s.average_6h,
      s.average_24h,
      s.best_24h,
    );
    return { ...s, score: scoreResult };
  });

  res.json({
    comparison: routeComparison.best_route ? routeComparison : providerComparison,
    routeComparison,
    routes: enrichedRoutes,
    providers: enrichedProviders,
    market_fx: fx,
    timestamp: new Date().toISOString(),
  });
});

export default router;
