import type { RequestHandler } from "express";

// Per-process safety bounds. No message bodies, emails, or raw tokens are kept.
// Multi-instance deployments should use a shared limiter in addition to this.
export function requestLimits(max: number, windowMs: number): RequestHandler {
  const entries = new Map<string, { count: number; resetAt: number }>();
  return (req, res, next) => {
    const now = Date.now();
    for (const [key, value] of entries) {
      if (value.resetAt <= now) entries.delete(key);
    }
    const key = req.userId;
    if (!key) { res.status(401).json({ error: "Sign-in required." }); return; }
    if (!entries.has(key) && entries.size >= 10_000) {
      res.status(503).json({ error: "Service is busy. Please retry." });
      return;
    }
    const entry = entries.get(key) ?? { count: 0, resetAt: now + windowMs };
    entries.set(key, entry);
    if (++entry.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      res.status(429).json({ error: "Too many requests. Please wait before trying again." });
      return;
    }
    next();
  };
}
