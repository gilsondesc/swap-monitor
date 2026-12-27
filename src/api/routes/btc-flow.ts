// src/api/routes/btc-flow.ts
import { Router } from 'express';
import {
  evaluateSideSwapPegOut,
  getBtcFlowSnapshot,
} from '../../services/btc-flow.service';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const snapshot = await getBtcFlowSnapshot();

    const sentDepixRaw = req.query['sentDepix'];
    const netBtcRaw = req.query['netBtc'];

    let evaluation = null;
    if (sentDepixRaw !== undefined && netBtcRaw !== undefined) {
      const sentDepix = parseFloat(String(sentDepixRaw));
      const netBtcReceived = parseFloat(String(netBtcRaw));

      if (snapshot.okx && snapshot.usdBrl) {
        evaluation = evaluateSideSwapPegOut({
          sentDepix,
          netBtcReceived,
          btcUsdt: snapshot.okx.btcUsdt,
          marketUsdBrl: snapshot.usdBrl,
          fastestFeeSatVb: snapshot.mempool?.fastestFee ?? null,
        });
      }
    }

    res.json({
      ...snapshot,
      evaluation,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
