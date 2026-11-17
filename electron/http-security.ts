import type { RequestHandler } from "express";

const allowedOrigins = new Set([
  "http://localhost:3000", "http://127.0.0.1:3000",
  "http://localhost:3001", "http://127.0.0.1:3001",
]);

/** Reject browser requests from unrelated sites before parsing or writing uploads. */
export const localRequestGuard: RequestHandler = (req, res, next) => {
  const origin = req.get("origin");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(req.hostname) ||
      (origin !== undefined && !allowedOrigins.has(origin)) ||
      req.get("sec-fetch-site") === "cross-site") {
    res.status(403).json({ success: false, error: "Only the local application may access this server." });
    return;
  }
  next();
};
