import { positiveId } from "../utils/validation";
import { asyncRouter } from "../middleware/asyncRouter";
import express, { Response } from "express";
import { pool } from "../models/db";
import { verifyToken, isAdmin, AuthRequest, requireModuleAccess } from "../middleware/auth";

const router = asyncRouter();

router.get("/", verifyToken, requireModuleAccess("inscripciones"), async (req: AuthRequest, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT e.*, s.id AS student_id, s.grade, c.title AS course_title
      FROM enrollments e
      JOIN students s ON e.student_id = s.id
      JOIN courses c ON e.course_id = c.id
      WHERE ($1 = 'admin' OR ($1 = 'student' AND s.user_id = $2)
        OR ($1 = 'teacher' AND c.teacher_id IN (SELECT id FROM teachers WHERE user_id = $2)))
      ORDER BY e.id ASC
    `, [req.user?.role, req.user?.id]);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error fetching enrollments" });
  }
});

router.post("/", verifyToken, requireModuleAccess("inscripciones"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const studentId = positiveId(req.body?.student_id);
    const courseId = positiveId(req.body?.course_id);

    const existing = await pool.query(
      "SELECT id FROM enrollments WHERE student_id = $1 AND course_id = $2",
      [studentId, courseId]
    );
    if (existing.rows.length > 0) {
      return res.status(400).json({ message: "Este estudiante ya está inscrito en este curso" });
    }

    const result = await pool.query(
      "INSERT INTO enrollments (student_id, course_id) VALUES ($1, $2) RETURNING *",
      [studentId, courseId]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    if (err.status) throw err;
    if (err.code === "23505") return res.status(409).json({ message: "Este estudiante ya está inscrito en este curso" });
    if (err.code === "23503") return res.status(400).json({ message: "Estudiante o curso no encontrado" });
    console.error(err);
    res.status(500).json({ message: "Error creating enrollment" });
  }
});

router.put("/:id", verifyToken, requireModuleAccess("inscripciones"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = positiveId(req.params.id);
    const studentId = positiveId(req.body?.student_id);
    const courseId = positiveId(req.body?.course_id);

    const existing = await pool.query(
      "SELECT id FROM enrollments WHERE student_id = $1 AND course_id = $2 AND id != $3",
      [studentId, courseId, id]
    );
    if (existing.rows.length > 0) {
      return res.status(400).json({ message: "Este estudiante ya está inscrito en este curso" });
    }

    const result = await pool.query(
      "UPDATE enrollments SET student_id = $1, course_id = $2 WHERE id = $3 RETURNING *",
      [studentId, courseId, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Matrícula no encontrada" });
    }
    res.json(result.rows[0]);
  } catch (err: any) {
    if (err.status) throw err;
    if (err.code === "23505") return res.status(409).json({ message: "Este estudiante ya está inscrito en este curso" });
    if (err.code === "23503") return res.status(400).json({ message: "Estudiante o curso no encontrado" });
    console.error(err);
    res.status(500).json({ message: "Error updating enrollment" });
  }
});

router.delete("/:id", verifyToken, requireModuleAccess("inscripciones"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = positiveId(req.params.id);
    const result = await pool.query(
      "DELETE FROM enrollments WHERE id = $1 RETURNING *",
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Matrícula no encontrada" });
    }
    res.json({ message: "Matrícula eliminada" });
  } catch (err: any) {
    if (err.status) throw err;
    console.error(err);
    res.status(500).json({ message: "Error deleting enrollment" });
  }
});

export default router;
