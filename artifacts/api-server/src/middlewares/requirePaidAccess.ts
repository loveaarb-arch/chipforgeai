import type { RequestHandler } from "express";
import { verifyAccountAccess } from "../lib/paidAccess";

export function createPaidAccessMiddleware(verify = verifyAccountAccess): RequestHandler {
  return async (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!req.userId) {
    res.status(401).json({ error: "Sign-in required." });
    return;
  }
  try {
    const access = await verify(req.userId);
    if (!access.complimentaryAccess && !access.subscribed) {
      res.status(402).json({ error: "An active paid subscription is required." });
      return;
    }
    next();
  } catch {
    req.log.warn("Paid access verification unavailable");
    res.status(503).json({ error: "Unable to verify paid access. Please retry. Access has not been granted." });
  }
  };
}

export const requirePaidAccess = createPaidAccessMiddleware();
