import { positiveId } from "../utils/validation";
import { courseAccess } from "../utils/courseAccess";
import { asyncRouter } from "../middleware/asyncRouter";
import express, { Response } from "express";
import { pool } from "../models/db";
import { verifyToken, isAdmin, AuthRequest, requireModuleAccess } from "../middleware/auth";

const router = asyncRouter();

router.get("/:id/topics", verifyToken, requireModuleAccess("asistencia", "calificaciones", "inscripciones", "maestros"), async (req: AuthRequest, res: Response) => {
  try {
    const id = positiveId(req.params.id);
    const result = await pool.query(
      `SELECT topics.id, topics.title, topics.description, topics.order_index
       FROM topics JOIN courses c ON c.id=topics.course_id
       WHERE course_id = $1 AND ${courseAccess("c", "$2", "$3")}
       ORDER BY order_index ASC, id ASC`,
      [id, req.user!.role, req.user!.id]
    );
    res.json(result.rows);
  } catch (err: any) {
    if (err.status) throw err;
    console.error("❌ Error fetching topics:", err);
    res.status(500).json({ message: "Error al obtener los temas del curso" });
  }
});

router.get("/", verifyToken, requireModuleAccess("asistencia", "calificaciones", "inscripciones", "maestros"), async (req: AuthRequest, res: Response) => {
  try {
    const role = req.user?.role;
    const userId = req.user?.id;
    let query = `
      SELECT DISTINCT
        c.id,
        c.title,
        c.description,
        c.teacher_id,
        u.name AS teacher_name
      FROM courses c
      LEFT JOIN teachers t ON c.teacher_id = t.id
      LEFT JOIN users u ON t.user_id = u.id
    `;
    let values: any[] = [];

    if (role === "teacher") {
      query += ` WHERE t.user_id = $1 `;
      values.push(userId);
    } else if (role === "student") {
      query += `
        JOIN enrollments e ON e.course_id = c.id
        JOIN students s ON s.id = e.student_id
        WHERE s.user_id = $1
      `;
      values.push(userId);
    }

    query += ` ORDER BY c.title ASC`;

    const result = await pool.query(query, values);
    res.json(result.rows);
  } catch (err) {
    console.error("❌ Error fetching courses:", err);
    res.status(500).json({ message: "Error interno al obtener los cursos" });
  }
});

router.post("/", verifyToken, requireModuleAccess("inscripciones"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { title, description, teacher_id } = req.body;
    if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
      return res.status(400).json({ message: "El título es obligatorio (máximo 200 caracteres)" });
    }
    const teacherId = teacher_id == null || teacher_id === "" ? null : positiveId(teacher_id);

    const result = await pool.query(
      "INSERT INTO courses (title, description, teacher_id) VALUES ($1, $2, $3) RETURNING *",
      [title.trim(), typeof description === "string" ? description.trim() : "", teacherId]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    if (err.status) throw err;
    if (err.code === "23503") return res.status(400).json({ message: "El maestro seleccionado no existe" });
    console.error("❌ Error creating course:", err);
    res.status(500).json({ message: "Error al crear el curso" });
  }
});

router.put("/:id", verifyToken, requireModuleAccess("inscripciones"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = positiveId(req.params.id);
    const { title, description, teacher_id } = req.body;

    const existingRes = await pool.query("SELECT * FROM courses WHERE id = $1", [id]);
    if (existingRes.rows.length === 0) return res.status(404).json({ message: "Curso no encontrado" });

    const current = existingRes.rows[0];
    let newTitle = current.title;
    if (title !== undefined) {
      if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
        return res.status(400).json({ message: "El título es obligatorio (máximo 200 caracteres)" });
      }
      newTitle = title.trim();
    }
    const newDesc = description !== undefined ? (typeof description === "string" ? description.trim() : "") : current.description;
    const newTeacherId = teacher_id !== undefined ? (teacher_id == null || teacher_id === "" ? null : positiveId(teacher_id)) : current.teacher_id;

    const result = await pool.query(
      "UPDATE courses SET title = $1, description = $2, teacher_id = $3 WHERE id = $4 RETURNING *",
      [newTitle, newDesc, newTeacherId, id]
    );
    res.json(result.rows[0]);
  } catch (err: any) {
    if (err.status) throw err;
    if (err.code === "23503") return res.status(400).json({ message: "El maestro seleccionado no existe" });
    console.error("❌ Error updating course:", err);
    res.status(500).json({ message: "Error al actualizar el curso" });
  }
});

router.delete("/:id", verifyToken, requireModuleAccess("inscripciones"), isAdmin, async (req: AuthRequest, res: Response) => {
  const client = await pool.connect();
  try {
    const id = positiveId(req.params.id);
    await client.query("BEGIN");

    const courseRes = await client.query("SELECT id FROM courses WHERE id = $1 FOR UPDATE", [id]);
    if (courseRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Curso no encontrado" });
    }

    const history = await client.query(
      `SELECT 1 WHERE EXISTS (SELECT 1 FROM enrollments WHERE course_id = $1)
         OR EXISTS (SELECT 1 FROM attendance WHERE course_id = $1)
         OR EXISTS (SELECT 1 FROM grades WHERE course_id = $1)`,
      [id]
    );
    if (history.rowCount) {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "El curso tiene matrículas, asistencia o calificaciones asociadas. Retíralas primero para conservar el historial." });
    }

    await client.query("DELETE FROM topics WHERE course_id = $1", [id]);
    await client.query("DELETE FROM courses WHERE id = $1", [id]);

    await client.query("COMMIT");
    res.json({ message: "Curso eliminado correctamente" });
  } catch (err: any) {
    await client.query("ROLLBACK");
    if (err.status) throw err;
    console.error("❌ Error deleting course:", err);
    res.status(500).json({ message: "Error al eliminar el curso" });
  } finally {
    client.release();
  }
});

export default router;
