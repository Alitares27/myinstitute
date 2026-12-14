import { cents, isoDate, positiveId, InputError } from "../utils/validation";
import { asyncRouter } from "../middleware/asyncRouter";
import express, { Response } from "express";
import { pool } from "../models/db";
import { verifyToken, adminOrFinance, AuthRequest, requireModuleAccess } from "../middleware/auth";

const router = asyncRouter();

router.get("/", verifyToken, requireModuleAccess("viajes-templo", "reservar-viajes", "pagos-templos"), async (req: AuthRequest, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT
        tt.id,
        tt.temple_id,
        t.name AS temple_name,
        to_char(tt.trip_date,'YYYY-MM-DD') AS date,
        tt.status,
        tt.archived_at,
        tt.cost
      FROM temple_trips tt
      JOIN temples t ON tt.temple_id = t.id
      WHERE ($1::boolean OR tt.archived_at IS NULL)
      ORDER BY tt.trip_date DESC
    `, [req.user?.role === "admin" && req.query.include_archived === "true"]);

    res.json(result.rows);
  } catch (err) {
    console.error("❌ Error fetching temple trips:", err);
    res.status(500).json({ message: "Error al obtener los viajes al templo" });
  }
});

router.post("/", verifyToken, requireModuleAccess("viajes-templo"), adminOrFinance, async (req: AuthRequest, res: Response) => {
  try {
    const { temple_id, date, status, cost } = req.body;

    positiveId(temple_id); isoDate(date); cents(cost);
    if (status && !["programado", "cancelado", "finalizado", "completado", "en_curso"].includes(status)) return res.status(400).json({ message: "Estado inválido" });
    if (!temple_id || !date || cost === undefined || cost === "") {
      return res.status(400).json({ message: "Todos los campos son obligatorios" });
    }

    const result = await pool.query(
      `INSERT INTO temple_trips (temple_id, trip_date, status, cost)
       SELECT $1,$2,$3,$4 FROM temples WHERE id=$1 AND archived_at IS NULL
       RETURNING *`,
      [temple_id, date, status || "programado", cost]
    );

    if(!result.rowCount)return res.status(409).json({message:"El templo no existe o está archivado"});
    res.status(201).json(result.rows[0]);

  } catch (err) {
    if (err instanceof InputError) return res.status(400).json({ message: err.message });
    console.error("❌ Error creating temple trip:", err);
    res.status(500).json({ message: "Error al crear el viaje" });
  }
});

router.put("/:id", verifyToken, requireModuleAccess("viajes-templo"), adminOrFinance, async (req: AuthRequest, res: Response) => {
  const id = positiveId(req.params.id);
  const { temple_id, date, status, cost } = req.body;
  positiveId(temple_id); isoDate(date); const costCents = cents(cost);
  if (!["programado", "cancelado", "finalizado", "completado", "en_curso"].includes(status)) throw new InputError("Estado inválido");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const trip = await client.query("SELECT id FROM temple_trips WHERE id=$1 FOR UPDATE", [id]);
    if (!trip.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Viaje no encontrado" }); }
    const reservations = await client.query("SELECT id,advance_payment FROM temple_attendance WHERE trip_id=$1 ORDER BY id FOR UPDATE", [id]);
    if (reservations.rows.some(row => cents(row.advance_payment) > costCents)) throw new InputError("El costo no puede ser menor que los pagos recibidos");
    const result = await client.query("UPDATE temple_trips SET temple_id=$1,trip_date=$2,status=$3,cost=$4 WHERE id=$5 RETURNING *", [temple_id,date,status,costCents/100,id]);
    await client.query("UPDATE temple_attendance SET pending_payment=$1-advance_payment WHERE trip_id=$2", [costCents/100,id]);
    await client.query("COMMIT");
    res.json(result.rows[0]);
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
});

router.delete("/:id", verifyToken, requireModuleAccess("viajes-templo"), adminOrFinance, async (req: AuthRequest, res: Response) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    await client.query("BEGIN");

    const tripRes = await client.query("SELECT id FROM temple_trips WHERE id = $1 FOR UPDATE", [id]);
    if (tripRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Viaje no encontrado" });
    }

    const reservations = await client.query("SELECT id,advance_payment FROM temple_attendance WHERE trip_id=$1 ORDER BY id FOR UPDATE", [id]);
    const payments = await client.query("SELECT id FROM temple_amortizations WHERE attendance_id IN (SELECT id FROM temple_attendance WHERE trip_id=$1) LIMIT 1", [id]);
    const history=await client.query(`SELECT e.id FROM financial_events e JOIN temple_attendance ta ON ta.id=e.reservation_id JOIN temple_trips tt ON tt.id=ta.trip_id WHERE ta.trip_id=$1 LIMIT 1`,[id]);
    if (payments.rowCount || history.rowCount || reservations.rows.some(row => Number(row.advance_payment) !== 0)) {
      await client.query("ROLLBACK");
      return res.status(409).json({message:"El viaje tiene movimientos financieros. Archívalo para conservar su historial."});
    }
    await client.query("DELETE FROM temple_attendance WHERE trip_id=$1", [id]);
    await client.query("DELETE FROM temple_trips WHERE id = $1", [id]);

    await client.query("COMMIT");
    res.json({ message: "Viaje eliminado correctamente" });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error deleting temple trip:", err);
    res.status(500).json({ message: "Error al eliminar el viaje" });
  } finally {
    client.release();
  }
});

router.patch("/:id/archive", verifyToken, requireModuleAccess("viajes-templo"), adminOrFinance, async (req: AuthRequest, res: Response) => {
  const result = await pool.query("UPDATE temple_trips SET archived_at=COALESCE(archived_at,NOW()) WHERE id=$1 RETURNING id", [positiveId(req.params.id)]);
  if (!result.rowCount) return res.status(404).json({message:"Viaje no encontrado"});
  res.json({message:"Viaje archivado; reservas y pagos conservados"});
});
export default router;
