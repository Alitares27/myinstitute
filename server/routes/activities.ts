import { positiveId, isoDate } from "../utils/validation";
import { asyncRouter } from "../middleware/asyncRouter";
import { Response } from "express";
import { pool } from "../models/db";
import { verifyToken, isAdmin, AuthRequest, requireModuleAccess } from "../middleware/auth";

const router = asyncRouter();

function validColor(value: unknown): boolean {
  return value === undefined || (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value));
}

function validActivityDatetime(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?/.test(value.trim())) {
    throw Object.assign(new Error("Fecha y hora inválidas"), { status: 400 });
  }
  const trimmed = value.trim();
  isoDate(trimmed.slice(0, 10));
  return trimmed;
}

function optionalNonNegativeNumber(value: unknown, label: string, integer = false): number | null {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || (integer && !Number.isInteger(num))) {
    throw Object.assign(new Error(`${label} inválido`), { status: 400 });
  }
  return num;
}

router.get("/", verifyToken, requireModuleAccess("actividades"), async (req: AuthRequest, res: Response) => {
  try {
    const params: any[] = [];
    const where: string[] = [];
    if (req.query.from) {
      params.push(isoDate(req.query.from));
      where.push(`a.activity_datetime::date >= $${params.length}::date`);
    }
    if (req.query.to) {
      params.push(isoDate(req.query.to));
      where.push(`a.activity_datetime::date <= $${params.length}::date`);
    }
    const result = await pool.query(
      `SELECT a.*, a.activity_datetime::text AS activity_datetime, u.name AS assigned_to_name
       FROM activity_plans a
       LEFT JOIN users u ON a.assigned_to = u.id
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY a.activity_datetime DESC`,
      params
    );
    res.json(result.rows);
  } catch (err: any) {
    if (err.status) throw err;
    res.status(500).json({ message: "Error al obtener actividades" });
  }
});

router.post("/", verifyToken, requireModuleAccess("actividades"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const {
      activity_name, activity_datetime, assigned_to,
      purpose, description, attendance, budget,
      assignments, spiritual, social, physical, intellectual, color,
    } = req.body;
    if (!validColor(color)) return res.status(400).json({ message: "Color inválido" });
    if (typeof activity_name !== "string" || !activity_name.trim() || activity_name.trim().length > 200) {
      return res.status(400).json({ message: "El nombre es requerido (máximo 200 caracteres)" });
    }
    const validDatetime = validActivityDatetime(activity_datetime);
    const assignedId = assigned_to == null || assigned_to === "" ? null : positiveId(assigned_to);
    const parsedAttendance = optionalNonNegativeNumber(attendance, "Asistencia", true);
    const parsedBudget = optionalNonNegativeNumber(budget, "Presupuesto");

    const result = await pool.query(
      `INSERT INTO activity_plans
        (activity_name, activity_datetime, assigned_to,
         purpose, description, attendance, budget,
         assignments, spiritual, social, physical, intellectual, color)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,COALESCE($13, '#2563eb'))
       RETURNING *`,
      [
        activity_name.trim(), validDatetime, assignedId,
        typeof purpose === "string" && purpose.trim() ? purpose.trim() : null,
        typeof description === "string" && description.trim() ? description.trim() : null,
        parsedAttendance,
        parsedBudget,
        typeof assignments === "string" && assignments.trim() ? assignments.trim() : null,
        Boolean(spiritual), Boolean(social), Boolean(physical), Boolean(intellectual), color ?? null,
      ]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    if (err.status) return res.status(err.status).json({ message: err.message });
    if (err.code === "23503") return res.status(400).json({ message: "El responsable seleccionado no existe" });
    console.error("Error creating activity:", err);
    res.status(500).json({ message: "Error al crear actividad" });
  }
});

router.put("/:id", verifyToken, requireModuleAccess("actividades"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = positiveId(req.params.id);
    const {
      activity_name, activity_datetime, assigned_to,
      purpose, description, attendance, budget,
      assignments, spiritual, social, physical, intellectual, color,
    } = req.body;
    if (!validColor(color)) return res.status(400).json({ message: "Color inválido" });
    if (typeof activity_name !== "string" || !activity_name.trim() || activity_name.trim().length > 200) {
      return res.status(400).json({ message: "El nombre es requerido (máximo 200 caracteres)" });
    }
    const validDatetime = validActivityDatetime(activity_datetime);
    const assignedId = assigned_to == null || assigned_to === "" ? null : positiveId(assigned_to);
    const parsedAttendance = optionalNonNegativeNumber(attendance, "Asistencia", true);
    const parsedBudget = optionalNonNegativeNumber(budget, "Presupuesto");

    const result = await pool.query(
      `UPDATE activity_plans SET
        activity_name = $1, activity_datetime = $2,
        assigned_to = $3, purpose = $4, description = $5,
        attendance = $6, budget = $7,
        assignments = $8, spiritual = $9, social = $10,
        physical = $11, intellectual = $12,
        color = COALESCE($14, color), updated_at = NOW()
       WHERE id = $13
       RETURNING *`,
      [
        activity_name.trim(), validDatetime, assignedId,
        typeof purpose === "string" && purpose.trim() ? purpose.trim() : null,
        typeof description === "string" && description.trim() ? description.trim() : null,
        parsedAttendance,
        parsedBudget,
        typeof assignments === "string" && assignments.trim() ? assignments.trim() : null,
        Boolean(spiritual), Boolean(social), Boolean(physical), Boolean(intellectual), id, color ?? null,
      ]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: "Actividad no encontrada" });
    res.json(result.rows[0]);
  } catch (err: any) {
    if (err.status) return res.status(err.status).json({ message: err.message });
    if (err.code === "23503") return res.status(400).json({ message: "El responsable seleccionado no existe" });
    console.error("Error updating activity:", err);
    res.status(500).json({ message: "Error al actualizar actividad" });
  }
});

router.delete("/:id", verifyToken, requireModuleAccess("actividades"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = positiveId(req.params.id);
    const result = await pool.query("DELETE FROM activity_plans WHERE id = $1 RETURNING *", [id]);
    if (result.rows.length === 0) return res.status(404).json({ message: "Actividad no encontrada" });
    res.json({ message: "Actividad eliminada correctamente" });
  } catch (err: any) {
    if (err.status) return res.status(err.status).json({ message: err.message });
    res.status(500).json({ message: "Error al eliminar actividad" });
  }
});

export default router;
