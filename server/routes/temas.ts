import { positiveId } from "../utils/validation";
import { asyncRouter } from "../middleware/asyncRouter";
import { Response } from "express";
import { pool } from "../models/db";
import { verifyToken, isAdmin, AuthRequest, requireModuleAccess } from "../middleware/auth";

const router = asyncRouter();

router.get("/", verifyToken, requireModuleAccess("discursantes"), async (req: AuthRequest, res: Response) => {
  try {
    const result = await pool.query("SELECT * FROM temas ORDER BY title ASC");
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ message: "Error al obtener temas" });
  }
});

router.post("/", verifyToken, requireModuleAccess("discursantes"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { title } = req.body;
    if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
      return res.status(400).json({ message: "El título es requerido (máximo 200 caracteres)" });
    }
    const result = await pool.query(
      "INSERT INTO temas (title) VALUES ($1) RETURNING *",
      [title.trim()]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ message: "Error al crear tema" });
  }
});

router.put("/:id", verifyToken, requireModuleAccess("discursantes"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = positiveId(req.params.id);
    const { title } = req.body;
    if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
      return res.status(400).json({ message: "El título es requerido (máximo 200 caracteres)" });
    }
    const result = await pool.query(
      "UPDATE temas SET title = $1 WHERE id = $2 RETURNING *",
      [title.trim(), id]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: "Tema no encontrado" });
    res.json(result.rows[0]);
  } catch (err: any) {
    if (err.status) return res.status(err.status).json({ message: err.message });
    res.status(500).json({ message: "Error al actualizar tema" });
  }
});

router.delete("/:id", verifyToken, requireModuleAccess("discursantes"), isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = positiveId(req.params.id);
    const result = await pool.query("DELETE FROM temas WHERE id = $1 RETURNING *", [id]);
    if (result.rows.length === 0) return res.status(404).json({ message: "Tema no encontrado" });
    res.json({ message: "Tema eliminado correctamente" });
  } catch (err: any) {
    if (err.status) return res.status(err.status).json({ message: err.message });
    if (err.code === "23503") return res.status(409).json({ message: "El tema está en uso por discursantes y no puede eliminarse" });
    res.status(500).json({ message: "Error al eliminar tema" });
  }
});

export default router;
