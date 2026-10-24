import express from "express";
import { AppError, validateInput } from "./validation.js";
import { SessionStore } from "./sessions.js";
import {
  createUpstreamClient,
  loadCaptcha,
  verify,
  upstreamError,
} from "./providers.js";
export function createApp({
  store = new SessionStore(),
  clientFactory = createUpstreamClient,
  captchaLoader = loadCaptcha,
  verifier = verify,
} = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "16kb" }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const origin = req.get("Origin");
    if (
      origin &&
      ![
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:3001",
        "http://localhost:3001",
      ].includes(origin)
    )
      return next(
        new AppError(
          "Origin không được phép trong bản thử localhost.",
          "ORIGIN_REJECTED",
          403,
        ),
      );
    next();
  });
  const counts = new Map();
  app.use("/api/:kind", (req, res, next) => {
    if (req.method !== "POST") return next();
    const now = Date.now();
    for (const [key, v] of counts)
      if (now - v.start > 60_000) counts.delete(key);
    const key = req.ip;
    const v = counts.get(key) || { start: now, n: 0 };
    v.n++;
    counts.set(key, v);
    if (v.n > 15)
      return next(
        new AppError(
          "Tối đa 15 thao tác mỗi phút trong bản thử. Chờ một phút.",
          "RATE_LIMIT",
          429,
        ),
      );
    next();
  });
  app.get("/api/health", (_req, res) =>
    res.json({ ok: true, liveVerificationTested: false }),
  );
  app.post("/api/:kind/captcha", async (req, res, next) => {
    let id;
    try {
      const { kind } = req.params;
      if (!["company", "invoice"].includes(kind))
        throw new AppError("Loại tra cứu không hợp lệ.");
      if (typeof req.body?.previousSessionId === "string") {
        const previous = store.entries.get(req.body.previousSessionId);
        if (previous?.kind === kind)
          store.entries.delete(req.body.previousSessionId);
      }
      const created = store.create(kind, clientFactory());
      id = created.id;
      const image = await captchaLoader(kind, created.entry);
      res.json({ sessionId: id, expiresAt: created.entry.expiresAt, ...image });
    } catch (e) {
      if (id) store.entries.delete(id);
      next(upstreamError(e));
    }
  });
  app.post("/api/:kind/verify", async (req, res, next) => {
    try {
      const { kind } = req.params;
      if (!["company", "invoice"].includes(kind))
        throw new AppError("Loại tra cứu không hợp lệ.");
      const input = validateInput(kind, req.body || {});
      const s = store.consume(req.body.sessionId, kind);
      res.json(await verifier(kind, s, input));
    } catch (e) {
      next(upstreamError(e));
    }
  });
  app.use((error, _req, res, _next) => {
    const e =
      error instanceof AppError
        ? error
        : new AppError(
            "Request không hợp lệ hoặc lỗi nội bộ.",
            "INVALID_REQUEST",
            400,
          );
    // Không log URL chứa CAPTCHA, cookie, key hoặc dữ liệu người nộp thuế.
    res.status(e.status).json({ error: { code: e.code, message: e.message, ...(e.diagnostics ? { diagnostics: e.diagnostics } : {}) } });
  });
  return app;
}
