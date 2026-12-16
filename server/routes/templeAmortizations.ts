import { readPage, pageOptions, addFilters, addSearch } from "../utils/pagination";
import { businessDate } from "../utils/businessDate";
import { cents, isoDate, positiveId } from "../utils/validation";
import { asyncRouter } from "../middleware/asyncRouter";
import { Router, Request, Response } from "express";
import { pool } from "../models/db";
import { verifyToken, adminOrTeacher, adminOrFinance, isAdmin, AuthRequest, requireModuleAccess } from "../middleware/auth";

const router = asyncRouter();

function paymentQuery(req: AuthRequest) {
  const params: any[] = [];
  const filters = addFilters(req, params, { member_id: "ta.user_id", temple_id: "tt.temple_id", trip_id: "ta.trip_id" });
  filters.push(...addSearch(req, params, ["u.name"]));
  if (!req.query.trip_id && !req.query.member_id) {
    params.push(businessDate());
    filters.push(`tt.status='programado' AND tt.trip_date >= $${params.length} AND tt.archived_at IS NULL AND t.archived_at IS NULL`);
  }
  const where = filters.length ? ` WHERE ${filters.join(" AND ")}` : "";
  const reservations = `SELECT ta.id,ta.advance_payment,ta.pending_payment FROM temple_attendance ta JOIN users u ON u.id=ta.user_id JOIN temple_trips tt ON tt.id=ta.trip_id JOIN temples t ON t.id=tt.temple_id${where}`;
  const base = paymentRowsSelect(where);
  let select = `SELECT * FROM (${base}) payment_rows`;
  if (req.query.payment_type) { params.push(String(req.query.payment_type)); select += ` WHERE payment_type=$${params.length}`; }
  const summary = `jsonb_build_object('totalPagado',COALESCE(SUM(payment_amount),0),'totalAdeudado',(SELECT COALESCE(SUM(pending_payment),0) FROM (${reservations}) debts),
    'totalSaldados',(SELECT COUNT(*) FROM (${reservations}) settled WHERE pending_payment=0),
    'efectivo',COALESCE(SUM(payment_amount) FILTER(WHERE payment_type='efectivo'),0),'transferencia',COALESCE(SUM(payment_amount) FILTER(WHERE payment_type='transferencia'),0),'donacion',COALESCE(SUM(payment_amount) FILTER(WHERE payment_type='donacion'),0))`;
  return { select, params, summary };
}

function paymentRowsSelect(where: string) {
  const and = where ? " AND " : " WHERE ";
  return `SELECT tam.id::bigint AS id,tam.attendance_id::bigint AS attendance_id,ta.user_id::bigint AS user_id,ta.trip_id::bigint AS trip_id,to_char(tt.trip_date,'YYYY-MM-DD')::text AS trip_date,
      t.name::text AS temple_name,u.name::text AS miembro_nombre,tam.payment_amount::numeric AS payment_amount,
      to_char(tam.payment_date,'YYYY-MM-DD')::text AS payment_date,tam.payment_type::text AS payment_type,
      ta.advance_payment AS monto_pagado_actual,ta.pending_payment AS monto_adeudado,FALSE AS is_advance
    FROM temple_amortizations tam
    JOIN temple_attendance ta ON ta.id=tam.attendance_id
    JOIN users u ON u.id=ta.user_id
    JOIN temple_trips tt ON tt.id=ta.trip_id
    JOIN temples t ON t.id=tt.temple_id ${where}
    UNION ALL
    SELECT -ta.id::bigint AS id,ta.id::bigint AS attendance_id,ta.user_id::bigint AS user_id,ta.trip_id::bigint AS trip_id,to_char(tt.trip_date,'YYYY-MM-DD')::text AS trip_date,
      t.name::text AS temple_name,u.name::text AS miembro_nombre,
      GREATEST(COALESCE(ta.advance_payment,0)-COALESCE(installments.total,0),0)::numeric AS payment_amount,
      to_char(ta.register_date,'YYYY-MM-DD')::text AS payment_date,'adelanto'::text AS payment_type,
      ta.advance_payment AS monto_pagado_actual,ta.pending_payment AS monto_adeudado,TRUE AS is_advance
    FROM temple_attendance ta
    JOIN users u ON u.id=ta.user_id
    JOIN temple_trips tt ON tt.id=ta.trip_id
    JOIN temples t ON t.id=tt.temple_id
    LEFT JOIN LATERAL (SELECT COALESCE(SUM(payment_amount),0) AS total FROM temple_amortizations WHERE attendance_id=ta.id) installments ON true
    ${where}${and}GREATEST(COALESCE(ta.advance_payment,0)-COALESCE(installments.total,0),0)>0`;
}
router.get("/report", verifyToken, requireModuleAccess("pagos-templos"), adminOrTeacher, async (req: AuthRequest, res: Response) => {
  const { select, params, summary } = paymentQuery(req);
  const result = await pool.query(`WITH filtered AS (${select}) SELECT COALESCE(json_agg(filtered),'[]'::json) AS items,${summary} AS summary FROM filtered`, params);
  res.json(result.rows[0]);
});
router.get("/events", verifyToken, requireModuleAccess("auditorias"), adminOrTeacher, async (req: AuthRequest, res: Response) => {
  res.json(await readPage(req, `SELECT e.*,actor.name AS actor_name,COALESCE(member.name,e.details->>'member_name') AS reservation_member_name
    FROM financial_events e
    LEFT JOIN users actor ON actor.id=e.actor_id
    LEFT JOIN temple_attendance reservation ON reservation.id=e.reservation_id
    LEFT JOIN users member ON member.id=CASE
      WHEN (e.details #>> '{after,user_id}') ~ '^[0-9]{1,10}$'
      THEN (e.details #>> '{after,user_id}')::bigint
      ELSE reservation.user_id
    END`, [], { created_at: "created_at" }, "created_at"));
});
router.get("/", verifyToken, requireModuleAccess("pagos-templos"), adminOrTeacher, async (req: AuthRequest, res: Response) => {
  const { select, params, summary } = paymentQuery(req);
  res.json(await readPage(req, select, params, { miembro_nombre: "miembro_nombre", payment_amount: "payment_amount", monto_adeudado: "monto_adeudado", payment_date: "payment_date", payment_type: "payment_type" }, "payment_date", summary));
});

router.get("/grouped", verifyToken, requireModuleAccess("pagos-templos"), adminOrTeacher, async (req: AuthRequest, res: Response) => {
  const { select, params } = paymentQuery(req);
  const { page, limit, order, direction } = pageOptions(req, {
    miembro_nombre: "miembro_nombre", payment_amount: "payment_amount", monto_adeudado: "monto_adeudado", trip_date: "trip_date",
  }, "miembro_nombre");
  const query = `WITH filtered AS NOT MATERIALIZED (${select}),
      grouped AS (
        SELECT user_id,trip_id,MAX(miembro_nombre) AS miembro_nombre,MAX(temple_name) AS temple_name,
          MAX(trip_date) AS trip_date,SUM(payment_amount) AS payment_amount,
          MAX(monto_adeudado) AS monto_adeudado,COUNT(*)::int AS payment_count,
          MAX(id)::int AS id
        FROM filtered GROUP BY user_id,trip_id
      ), page_rows AS (
        SELECT * FROM grouped ORDER BY ${order} ${direction},trip_date DESC,user_id ASC
        LIMIT $${params.length+1} OFFSET $${params.length+2}
      )
    SELECT COALESCE((SELECT json_agg(row_to_json(page_rows)) FROM page_rows),'[]'::json) AS items,
      (SELECT COUNT(*)::int FROM grouped) AS total,
      (SELECT jsonb_build_object(
        'totalPagado',COALESCE(SUM(payment_amount),0),
        'totalAdeudado',COALESCE(SUM(monto_adeudado),0),
        'totalSaldados',COUNT(*) FILTER(WHERE monto_adeudado=0)
      ) FROM grouped) AS summary`;
  const result = await pool.query(query, [...params, limit, (page-1)*limit]);
  res.json({ ...result.rows[0], page, limit });
});

router.get("/member/:memberId/trip/:tripId/records", verifyToken, requireModuleAccess("pagos-templos"), adminOrTeacher, async (req: AuthRequest, res: Response) => {
  const memberId = positiveId(req.params.memberId);
  const tripId = positiveId(req.params.tripId);
  const records = paymentRowsSelect("WHERE ta.user_id=$1 AND ta.trip_id=$2");
  const result = await pool.query(`SELECT * FROM (${records}) payment_rows ORDER BY payment_date DESC,id DESC`, [memberId,tripId]);
  res.json(result.rows);
});

router.post("/batch", verifyToken, isAdmin, async (req: AuthRequest, res: Response) => {
  const payments = req.body?.payments;
  if (!Array.isArray(payments) || payments.length === 0 || payments.length > 500) {
    return res.status(400).json({ message: "Selecciona al menos un pago para registrar" });
  }

  let normalized: Array<{ attendance_id: number; payment_amount: number; payment_type: string }>;
  try {
    const seen = new Set<number>();
    normalized = payments.map((item: any) => {
      const attendance_id = positiveId(item?.attendance_id);
      if (seen.has(attendance_id)) throw Object.assign(new Error("Una reserva aparece más de una vez"), { status: 400 });
      seen.add(attendance_id);
      const payment_amount = cents(item?.payment_amount, false) / 100;
      const payment_type = String(item?.payment_type || "");
      if (!["efectivo", "transferencia", "donacion"].includes(payment_type)) throw Object.assign(new Error("Medio de pago inválido"), { status: 400 });
      return { attendance_id, payment_amount, payment_type };
    });
  } catch (error: any) {
    return res.status(error.status || 400).json({ message: error.message || "Datos de pago inválidos" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const created = [];
    for (const payment of normalized) {
      const result = await client.query(
        "SELECT advance_payment,pending_payment FROM temple_attendance WHERE id=$1 FOR UPDATE",
        [payment.attendance_id]
      );
      if (!result.rowCount) throw Object.assign(new Error("Una de las reservas seleccionadas ya no existe"), { status: 404 });
      const current = result.rows[0];
      const pendingCents = cents(current.pending_payment || 0);
      const amountCents = cents(payment.payment_amount, false);
      if (pendingCents <= 0 || amountCents > pendingCents) {
        throw Object.assign(new Error("Uno de los montos supera el saldo pendiente de su reserva"), { status: 400 });
      }
      const newAdvance = (cents(current.advance_payment || 0) + amountCents) / 100;
      const newPending = (pendingCents - amountCents) / 100;
      const amortization = await client.query(
        `INSERT INTO temple_amortizations(attendance_id,payment_amount,payment_date,payment_type)
         VALUES($1,$2,$3,$4) RETURNING *`,
        [payment.attendance_id, payment.payment_amount, businessDate(), payment.payment_type]
      );
      await client.query("UPDATE temple_attendance SET advance_payment=$1,pending_payment=$2 WHERE id=$3", [newAdvance, newPending, payment.attendance_id]);
      await client.query(
        "INSERT INTO financial_events(actor_id,event_type,reservation_id,payment_id,details) VALUES($1,'payment_created',$2,$3,$4::jsonb)",
        [req.user!.id, payment.attendance_id, amortization.rows[0].id, JSON.stringify({ amount: payment.payment_amount, payment_date: businessDate(), payment_type: payment.payment_type, batch: true })]
      );
      created.push(amortization.rows[0]);
    }
    await client.query("COMMIT");
    return res.status(201).json({ message: `Se registraron ${created.length} pagos`, payments: created });
  } catch (error: any) {
    try { await client.query("ROLLBACK"); } catch { }
    return res.status(error.status || 500).json({ message: error.message || "No se pudo registrar el pago por lotes" });
  } finally {
    client.release();
  }
});

router.post(
  "/",
  verifyToken, requireModuleAccess("pagos-templos"),
  adminOrFinance,
  async (req: AuthRequest, res: Response) => {
    try {
      const { attendance_id, payment_amount, payment_date, payment_type } = req.body;

      positiveId(attendance_id);
      if (payment_date) isoDate(payment_date);
      if (payment_type && !["efectivo", "transferencia", "donacion"].includes(payment_type)) return res.status(400).json({ message: "Medio de pago inválido" });
      if (!attendance_id) {
        return res.status(400).json({ message: "attendance_id es requerido" });
      }

      const amount = cents(payment_amount, false) / 100;
      if (Number.isNaN(amount) || amount <= 0) {
        return res.status(400).json({ message: "payment_amount debe ser un número positivo" });
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const attendanceResult = await client.query(
          "SELECT advance_payment, pending_payment FROM temple_attendance WHERE id = $1 FOR UPDATE",
          [attendance_id]
        );

        if (attendanceResult.rows.length === 0) {
          await client.query("ROLLBACK");
          return res.status(404).json({ message: "Asistencia no encontrada" });
        }

        const currentAttendance = attendanceResult.rows[0];
        const currentPending = Number(currentAttendance.pending_payment || 0);

        if (amount > currentPending) {
          await client.query("ROLLBACK");
          return res.status(400).json({ message: "El pago no puede ser mayor al saldo pendiente" });
        }

        const newAdvance = (cents(currentAttendance.advance_payment || 0) + cents(amount)) / 100;
        const newPending = (cents(currentPending) - cents(amount)) / 100;

        const amortizationResult = await client.query(
          `INSERT INTO temple_amortizations (attendance_id, payment_amount, payment_date, payment_type)
           VALUES ($1, $2, $3, $4)
           RETURNING *`,
          [attendance_id, amount, payment_date || businessDate(), payment_type || "efectivo"]
        );

        await client.query(
          `UPDATE temple_attendance
            SET advance_payment = $1,
                pending_payment = $2
            WHERE id = $3`,
          [newAdvance, newPending, attendance_id]
        );

        await client.query("INSERT INTO financial_events(actor_id,event_type,reservation_id,payment_id,details) VALUES($1,'payment_created',$2,$3,$4::jsonb)",
          [req.user!.id, attendance_id, amortizationResult.rows[0].id, JSON.stringify({ amount, payment_date, payment_type })]);
        await client.query("COMMIT");

        res.status(201).json({
          amortization: amortizationResult.rows[0],
          updatedAttendance: {
            id: attendance_id,
            advance_payment: newAdvance,
            pending_payment: newPending
          }
        });
      } catch (err) {
        try { await client.query("ROLLBACK"); } catch { }
        console.error("Error crear amortización:", err);
        res.status(500).json({ message: "Error al registrar el pago" });
      } finally {
        client.release();
      }
    } catch (err: any) {
      if (err.status === 400) return res.status(400).json({ message: err.message });
      console.error("Error en endpoint:", err);
      res.status(500).json({ message: "Error interno del servidor" });
    }
  }
);

router.put(
  "/:id",
  verifyToken, requireModuleAccess("pagos-templos"),
  adminOrFinance,
  async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const { payment_amount, payment_date, payment_type } = req.body;

    positiveId(id);
    if (payment_date) isoDate(payment_date);
    if (payment_type && !["efectivo", "transferencia", "donacion"].includes(payment_type)) return res.status(400).json({ message: "Medio de pago inválido" });
    const amount = cents(payment_amount, false) / 100;
    if (Number.isNaN(amount) || amount <= 0) {
      return res.status(400).json({ message: "payment_amount debe ser un número positivo" });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const amortResult = await client.query(
        "SELECT attendance_id, payment_amount FROM temple_amortizations WHERE id = $1",
        [id]
      );
      if (amortResult.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Pago no encontrado" });
      }

      let oldAmount = Number(amortResult.rows[0].payment_amount);
      const attendanceId = amortResult.rows[0].attendance_id;

      const attendanceResult = await client.query(
        "SELECT advance_payment, pending_payment FROM temple_attendance WHERE id = $1 FOR UPDATE",
        [attendanceId]
      );
      if (attendanceResult.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Asistencia no encontrada" });
      }

      const lockedPayment = await client.query("SELECT payment_amount FROM temple_amortizations WHERE id=$1 FOR UPDATE", [id]);
      if (!lockedPayment.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Pago no encontrado" }); }
      oldAmount = Number(lockedPayment.rows[0].payment_amount);
      const currentAdvance = Number(attendanceResult.rows[0].advance_payment || 0);
      const currentPending = Number(attendanceResult.rows[0].pending_payment || 0);

      const newAdvance = (cents(currentAdvance) - cents(oldAmount) + cents(amount)) / 100;
      const newPending = (cents(currentPending) + cents(oldAmount) - cents(amount)) / 100;

      if (newPending < 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "El monto excede el saldo total del miembro" });
      }
      if (newAdvance < 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "El monto no puede ser menor que cero" });
      }

      const updatedAmort = await client.query(
        `UPDATE temple_amortizations
            SET payment_amount = $1,
                payment_date   = $2,
                payment_type   = $3
          WHERE id = $4
          RETURNING *`,
        [amount, payment_date || businessDate(), payment_type || "efectivo", id]
      );

      await client.query(
        `UPDATE temple_attendance
            SET advance_payment = $1,
                pending_payment = $2
          WHERE id = $3`,
        [newAdvance, newPending, attendanceId]
      );

      await client.query("INSERT INTO financial_events(actor_id,event_type,reservation_id,payment_id,details) VALUES($1,'payment_updated',$2,$3,$4::jsonb)",
        [req.user!.id, attendanceId, Number(id), JSON.stringify({ old_amount: oldAmount, new_amount: amount, payment_date, payment_type })]);
      await client.query("COMMIT");

      res.json({
        amortization: updatedAmort.rows[0],
        updatedAttendance: { advance_payment: newAdvance, pending_payment: newPending }
      });
    } catch (err) {
      try { await client.query("ROLLBACK"); } catch { }
      console.error("Error editar amortización:", err);
      res.status(500).json({ message: "Error al editar el pago" });
    } finally {
      client.release();
    }
  }
);

router.delete(
  "/:id",
  verifyToken, requireModuleAccess("pagos-templos"),
  adminOrFinance,
  async (req: AuthRequest, res: Response) => {
    const id = String(positiveId(req.params.id));

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const amortResult = await client.query(
        "SELECT attendance_id, payment_amount FROM temple_amortizations WHERE id = $1",
        [id]
      );
      if (amortResult.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Pago no encontrado" });
      }

      let oldAmount = Number(amortResult.rows[0].payment_amount);
      const attendanceId = amortResult.rows[0].attendance_id;

      const attendanceResult = await client.query(
        "SELECT advance_payment, pending_payment FROM temple_attendance WHERE id = $1 FOR UPDATE",
        [attendanceId]
      );
      if (attendanceResult.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Asistencia no encontrada" });
      }

      const lockedPayment = await client.query("SELECT payment_amount FROM temple_amortizations WHERE id=$1 FOR UPDATE", [id]);
      if (!lockedPayment.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Pago no encontrado" }); }
      oldAmount = Number(lockedPayment.rows[0].payment_amount);
      const currentAdvance = Number(attendanceResult.rows[0].advance_payment || 0);
      const currentPending = Number(attendanceResult.rows[0].pending_payment || 0);

      const newAdvance = (cents(currentAdvance) - cents(oldAmount)) / 100;
      const newPending = (cents(currentPending) + cents(oldAmount)) / 100;
      if (newAdvance < 0) { await client.query("ROLLBACK"); return res.status(409).json({ message: "El saldo histórico requiere conciliación antes de eliminar este pago" }); }

      await client.query("INSERT INTO financial_events(actor_id,event_type,reservation_id,payment_id,details) SELECT $1,'payment_reversed',attendance_id,id,to_jsonb(temple_amortizations) FROM temple_amortizations WHERE id=$2", [req.user!.id, id]);
      await client.query("DELETE FROM temple_amortizations WHERE id = $1", [id]);

      await client.query(
        `UPDATE temple_attendance
            SET advance_payment = $1,
                pending_payment = $2
          WHERE id = $3`,
        [newAdvance, newPending, attendanceId]
      );

      await client.query("COMMIT");

      res.json({ message: "Pago eliminado correctamente", id: Number(id) });
    } catch (err) {
      try { await client.query("ROLLBACK"); } catch { }
      console.error("Error eliminar amortización:", err);
      res.status(500).json({ message: "Error al eliminar el pago" });
    } finally {
      client.release();
    }
  }
);

export default router;
