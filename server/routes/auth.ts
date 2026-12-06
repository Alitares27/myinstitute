import { asyncRouter } from "../middleware/asyncRouter";
import { verifyToken, isAdmin, AuthRequest } from "../middleware/auth";
import { pool } from "../models/db";
const router = asyncRouter();
router.get("/auth/me", verifyToken, (req: AuthRequest, res) => {
  const { id, role, permissions, tokenVersion } = req.user!;
  res.json({ id, role, permissions, tokenVersion });
});
router.get("/security-events", verifyToken, isAdmin, async (_req, res) => {
  const result = await pool.query(`SELECT event.id, event.occurred_at, event.actor_id, actor.name AS actor_name,
      event.target_id, target.name AS target_name, event.action, event.outcome, event.module
    FROM security_events event
    LEFT JOIN users actor ON actor.id=event.actor_id
    LEFT JOIN users target ON target.id=event.target_id
    ORDER BY event.id DESC LIMIT 100`);
  res.json(result.rows);
});
router.post("/logout", verifyToken, async (req: AuthRequest, res) => {
  await pool.query("UPDATE users SET token_version=token_version+1 WHERE id=$1", [req.user!.id]);
  res.json({ message: "Todas las sesiones de la cuenta se cerraron correctamente" });
});
export default router;
