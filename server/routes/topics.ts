import { courseAccess } from "../utils/courseAccess";
import { positiveId } from "../utils/validation";
import { asyncRouter } from "../middleware/asyncRouter";
import express, { Response } from "express";
import { pool } from "../models/db";
import { verifyToken, isAdmin, AuthRequest, requireModuleAccess } from "../middleware/auth";

const router = asyncRouter();

router.get("/", verifyToken, requireModuleAccess("asistencia", "calificaciones", "inscripciones", "maestros"), async (req: AuthRequest, res: Response) => {
  try {
    const { course_id } = req.query;
    let query = `SELECT topics.* FROM topics JOIN courses c ON c.id=topics.course_id WHERE ${courseAccess("c", "$1", "$2")}`;
    const params: any[] = [req.user!.role, req.user!.id];

    if (course_id) {
      query += " AND topics.course_id = $3";
      params.push(positiveId(course_id));
    }

    query += " ORDER BY course_id, order_index ASC";
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error("Error fetching topics:", err);
    res.status(500).json({ message: "Error al obtener temas" });
  }
});

router.post("/", verifyToken, requireModuleAccess("inscripciones"), isAdmin, async (req: AuthRequest, res: Response) => {
  const courseId = positiveId(req.body?.course_id);
  const { title, description, order_index } = req.body;
  if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
    return res.status(400).json({ message: "El título es obligatorio (máximo 200 caracteres)" });
  }
  const orderIdx = order_index == null || order_index === "" ? 0 : Number(order_index);
  if (!Number.isInteger(orderIdx) || orderIdx < 0) {
    return res.status(400).json({ message: "El orden debe ser un entero positivo o cero" });
  }
  try {
    const result = await pool.query(
      "INSERT INTO topics (course_id, title, description, order_index) VALUES ($1, $2, $3, $4) RETURNING *",
      [courseId, title.trim(), typeof description === "string" ? description.trim() : null, orderIdx]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    if (err.code === "23503") return res.status(400).json({ message: "El curso seleccionado no existe" });
    res.status(500).json({ message: "Error al crear tema" });
  }
});

router.put("/:id", verifyToken, requireModuleAccess("inscripciones"), isAdmin, async (req: AuthRequest, res: Response) => {
  const id = positiveId(req.params.id);
  const { title, description, order_index } = req.body;
  if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
    return res.status(400).json({ message: "El título es obligatorio (máximo 200 caracteres)" });
  }
  const orderIdx = order_index == null || order_index === "" ? 0 : Number(order_index);
  if (!Number.isInteger(orderIdx) || orderIdx < 0) {
    return res.status(400).json({ message: "El orden debe ser un entero positivo o cero" });
  }
  try {
    const result = await pool.query(
      "UPDATE topics SET title = $1, description = $2, order_index = $3 WHERE id = $4 RETURNING *",
      [title.trim(), typeof description === "string" ? description.trim() : null, orderIdx, id]
    );
    if (!result.rowCount) return res.status(404).json({ message: "Tema no encontrado" });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ message: "Error al actualizar" });
  }
});

router.delete("/:id", verifyToken, requireModuleAccess("inscripciones"), isAdmin, async (req: AuthRequest, res: Response) => {
  const id = positiveId(req.params.id);
  try {
    const result = await pool.query("DELETE FROM topics WHERE id = $1 RETURNING id", [id]);
    if (!result.rowCount) return res.status(404).json({ message: "Tema no encontrado" });
    res.json({ message: "Tema eliminado correctamente" });
  } catch (err: any) {
    if (err.code === "23503") return res.status(409).json({ message: "El tema tiene asistencias registradas y no puede eliminarse" });
    res.status(500).json({ message: "Error al eliminar" });
  }
});

export default router;
