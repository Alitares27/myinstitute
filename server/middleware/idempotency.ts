import { createHash } from "crypto";
import { Request, Response, NextFunction } from "express";
import { pool } from "../models/db";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function actorScope(req: Request): string {
  const auth = req.headers.authorization || "";
  return createHash("sha256").update(auth).digest("hex").slice(0, 64);
}

export async function offlineIdempotency(req: Request, res: Response, next: NextFunction) {
  if (!MUTATING_METHODS.has(req.method)) return next();
  const rawQueueId = req.header("X-Offline-Queue-Id");
  if (!rawQueueId) return next();
  const queueId = rawQueueId.trim();
  if (!queueId || queueId.length > 100) return next();

  const scope = actorScope(req);
  const path = req.originalUrl.split("?")[0].slice(0, 255);

  try {
    const cached = await pool.query(
      `SELECT status_code, response_body
       FROM offline_idempotency
       WHERE actor_scope = $1 AND queue_id = $2 AND method = $3 AND path = $4`,
      [scope, queueId, req.method, path]
    );
    if (cached.rowCount) {
      const row = cached.rows[0];
      return res.status(row.status_code).json(row.response_body);
    }
  } catch (err: any) {
    if (err?.code !== "42P01") {
      console.error("Error leyendo offline_idempotency:", err.message);
    }
    return next();
  }

  const originalJson = res.json.bind(res);
  let capturedBody: unknown;
  res.json = ((body: unknown) => {
    capturedBody = body;
    return originalJson(body);
  }) as Response["json"];

  res.once("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 300 || capturedBody === undefined) return;
    void pool.query(
      `INSERT INTO offline_idempotency (actor_scope, queue_id, method, path, status_code, response_body)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (actor_scope, queue_id, method, path) DO NOTHING`,
      [scope, queueId, req.method, path, res.statusCode, JSON.stringify(capturedBody)]
    ).catch((err: any) => {
      if (err?.code !== "42P01") {
        console.error("Error guardando offline_idempotency:", err.message);
      }
    });
  });

  next();
}
