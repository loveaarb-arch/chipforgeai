import express, { type Express, type ErrorRequestHandler } from "express";
import { ZodError } from "zod/v4";
import { AiPrivacyError } from "./lib/aiPrivacy";
import { BillingError } from "./lib/billing/domain";
import cors from "cors";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());

app.use(cors((req, callback) => {
  const origin = req.headers.origin;
  const hosts = new Set([
    req.headers.host,
    process.env.REPLIT_DEV_DOMAIN,
    process.env.REPLIT_EXPO_DEV_DOMAIN,
    process.env.EXPO_PUBLIC_DOMAIN,
  ].filter(Boolean));
  let allowed = false;
  if (origin) {
    try {
      const url = new URL(origin);
      allowed = hosts.has(url.host) && (url.protocol === "https:" ||
        (process.env.NODE_ENV !== "production" && url.hostname === "localhost"));
    } catch { /* Malformed origins are not allowed. */ }
  }
  callback(null, { credentials: true, origin: allowed });
}));
app.use(express.json({ limit: "512kb" }));
app.use(express.urlencoded({ extended: true, limit: "512kb" }));
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

// Resolve the publishable key from the incoming request host so the same
// server can serve multiple Clerk custom domains. Falls back to
// CLERK_PUBLISHABLE_KEY when the host doesn't map to a custom domain.
app.use(
  clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  })),
);

app.use("/api", router);

const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  if (res.headersSent) { res.end(); return; }
  const status = error instanceof BillingError ? error.status : error instanceof ZodError || error instanceof AiPrivacyError ? 400 :
    typeof error === "object" && error !== null && "status" in error && error.status === 413 ? 413 : 500;
  // Never serialize SDK/database errors: they may contain prompts or SQL data.
  req.log.warn({ status }, "Request could not be completed");
  res.status(status).json({
    error: error instanceof BillingError ? error.message : status === 400 ? "Invalid or oversized request. Please check your input." :
      status === 413 ? "Request is too large." : "Unable to complete the request. Please retry.",
  });
};
app.use(errorHandler);

export default app;
