import { Router, type IRouter } from "express";
import { verifyAccountAccess } from "../lib/paidAccess";
import { requireAuth } from "../middlewares/requireAuth";
import { requestLimits } from "../middlewares/requestLimits";

const router: IRouter = Router();

router.get("/account/access", requireAuth, requestLimits(60, 60_000), async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    res.json(await verifyAccountAccess(req.userId!));
  } catch {
    // Don't include account details or authentication data in logs/responses.
    req.log.warn("Unable to verify complimentary account access");
    res.status(503).json({ error: "Account access verification is unavailable. Please try again." });
  }
});

export default router;