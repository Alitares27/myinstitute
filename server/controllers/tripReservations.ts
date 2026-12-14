import { pageOptions } from "../utils/pagination";
import { Request, Response } from "express";
import { pool } from "../models/db";
import { positiveId, isoDate, reservationBalance, InputError } from "../utils/validation";
import { businessDate } from "../utils/businessDate";

const reservationBase = `SELECT tr.*,u.name AS user_name,u.document AS user_document,to_char(tp.trip_date,'YYYY-MM-DD') AS trip_date,tp.cost,tp.status AS trip_status,
  tp.archived_at AS trip_archived_at,t.archived_at AS temple_archived_at,t.name AS temple_name
  FROM temple_attendance tr JOIN users u ON u.id=tr.user_id JOIN temple_trips tp ON tp.id=tr.trip_id JOIN temples t ON t.id=tp.temple_id`;
const reservationSelect = `${reservationBase.replace("SELECT tr.*", "SELECT pay.total_amortizado,pay.num_pagos,tr.*")}
  LEFT JOIN LATERAL (SELECT COALESCE(SUM(payment_amount),0) AS total_amortizado,COUNT(*)::int AS num_pagos FROM temple_amortizations WHERE attendance_id=tr.id) pay ON true`;

export async function getReservations(req: Request, res: Response) {

  const params: any[] = [];
  const filters: string[] = [];
  for (const [key, column] of [["trip_id", "tr.trip_id"], ["user_id", "tr.user_id"]]) {
    if (req.query[key]) { params.push(positiveId(req.query[key])); filters.push(`${column} = $${params.length}`); }
  }
  if (req.query.search) {
    params.push(`%${String(req.query.search).slice(0, 100)}%`);
    filters.push(`(u.name ILIKE $${params.length} OR to_char(tp.trip_date, 'DD/MM/YYYY') ILIKE $${params.length})`);
  }
  const where = filters.length ? ` WHERE ${filters.join(" AND ")}` : "";
  const sorts: Record<string, string> = { user_name: "user_name", trip_date: "trip_date", adelanto: "(advance_payment - total_amortizado)", abonos: "total_amortizado", pagado: "advance_payment", saldo: "pending_payment" };
  const { page, limit, order, direction } = pageOptions(req, sorts, "id");
  const needsPayments = ["adelanto", "abonos"].includes(String(req.query.sort));
  const base = (needsPayments ? reservationSelect : reservationBase) + where;
  const result = await pool.query(`WITH filtered AS NOT MATERIALIZED (${base}),page_rows AS (
      SELECT * FROM filtered ORDER BY ${order} ${direction},id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    ) SELECT (SELECT COALESCE(json_agg(item),'[]'::json) FROM (
      SELECT page_rows.*${needsPayments ? "" : ",pay.total_amortizado,pay.num_pagos"}
      FROM page_rows ${needsPayments ? "" : "LEFT JOIN LATERAL (SELECT COALESCE(SUM(payment_amount),0) AS total_amortizado,COUNT(*)::int AS num_pagos FROM temple_amortizations WHERE attendance_id=page_rows.id) pay ON true"}
      ORDER BY ${order} ${direction},page_rows.id DESC
    ) item) AS items,COUNT(*)::int AS total,COALESCE(SUM(advance_payment),0) AS total_paid,COALESCE(SUM(pending_payment),0) AS total_pending FROM filtered`, [...params, limit, (page - 1) * limit]);
  res.json({ ...result.rows[0], summary: { totalPaid: Number(result.rows[0].total_paid), totalPending: Number(result.rows[0].total_pending) }, page, limit });
}

export async function getReservationsGrouped(req: Request, res: Response) {
  const params: any[] = [];
  const filters: string[] = [];
  for (const [key, column] of [["trip_id", "tr.trip_id"], ["user_id", "tr.user_id"]]) {
    if (req.query[key]) { params.push(positiveId(req.query[key])); filters.push(`${column}=$${params.length}`); }
  }
  if (req.query.search) {
    params.push(`%${String(req.query.search).slice(0, 100)}%`);
    filters.push(`(u.name ILIKE $${params.length} OR to_char(tp.trip_date,'DD/MM/YYYY') ILIKE $${params.length})`);
  }
  const where = filters.length ? ` WHERE ${filters.join(" AND ")}` : "";
  params.push(businessDate());
  const todayParam = `$${params.length}`;
  const paymentStatus = String(req.query.payment_status || "");
  if (paymentStatus && !["paid", "balance"].includes(paymentStatus)) throw new InputError("Estado de pago inválido");
  const paymentHaving = paymentStatus === "paid"
    ? " HAVING COALESCE(SUM(pending_payment),0)=0"
    : paymentStatus === "balance"
      ? " HAVING COALESCE(SUM(pending_payment),0)>0"
      : "";
  const sorts: Record<string, string> = { user_name: "user_name", trip_date: "trip_date", adelanto: "adelanto", abonos: "abonos", pagado: "pagado", saldo: "saldo" };
  const { page, limit, order, direction } = pageOptions(req, sorts, "user_name");
  const query = `WITH filtered AS NOT MATERIALIZED (${reservationSelect}${where}),
      future_programmed AS (
        SELECT * FROM filtered WHERE trip_status='programado' AND trip_date >= ${todayParam}
          AND trip_archived_at IS NULL AND temple_archived_at IS NULL
      ),
      last_previous AS (
        SELECT DISTINCT ON (user_id) * FROM filtered WHERE trip_date < ${todayParam}
        ORDER BY user_id,trip_date DESC,id DESC
      ),
      selected AS (
        SELECT * FROM future_programmed
        UNION ALL
        SELECT previous.* FROM last_previous previous
        WHERE NOT EXISTS (SELECT 1 FROM future_programmed upcoming WHERE upcoming.user_id=previous.user_id)
      ),
      grouped AS (
        SELECT user_id, MAX(user_name) AS user_name, MAX(user_document) AS user_document,
          COUNT(*)::int AS reservation_count,
          COALESCE(SUM(GREATEST(advance_payment-total_amortizado,0)),0) AS adelanto,
          COALESCE(SUM(total_amortizado),0) AS abonos,
          COALESCE(SUM(advance_payment),0) AS pagado,
          COALESCE(SUM(pending_payment),0) AS saldo,
          MAX(trip_date) AS trip_date,
          json_agg(json_build_object('trip_id',trip_id,'trip_date',trip_date,'temple_name',temple_name) ORDER BY trip_date) AS trips,
          MAX(id)::int AS id
        FROM selected GROUP BY user_id${paymentHaving}
      ), page_rows AS (
        SELECT * FROM grouped ORDER BY ${order} ${direction},user_id DESC
        LIMIT $${params.length+1} OFFSET $${params.length+2}
      )
    SELECT COALESCE((SELECT json_agg(row_to_json(page_rows)) FROM page_rows),'[]'::json) AS items,
      (SELECT COUNT(*)::int FROM grouped) AS total,
      (SELECT jsonb_build_object('totalPaid',COALESCE(SUM(pagado),0),'totalPending',COALESCE(SUM(saldo),0)) FROM grouped) AS summary`;
  const result = await pool.query(query, [...params, limit, (page-1)*limit]);
  res.json({ ...result.rows[0], page, limit });
}

export async function getMemberReservationDetails(req: Request, res: Response) {
  const userId = positiveId(req.params.userId);
  const result = await pool.query(`SELECT reservationSelect.*,COALESCE(payments.items,'[]'::json) AS payments
    FROM (${reservationSelect}) reservationSelect
    JOIN temple_attendance tr ON tr.id=reservationSelect.id
    LEFT JOIN LATERAL (
      SELECT json_agg(json_build_object('id',tam.id,'payment_amount',tam.payment_amount,'payment_date',tam.payment_date,'payment_type',tam.payment_type) ORDER BY tam.payment_date,tam.id) AS items
      FROM temple_amortizations tam WHERE tam.attendance_id=tr.id
    ) payments ON true
    WHERE reservationSelect.user_id=$1 ORDER BY reservationSelect.trip_date,reservationSelect.id`, [userId]);
  res.json(result.rows);
}

export async function reservationOptions(req: Request, res: Response) {
  const trip = positiveId(req.query.trip_id);
  const result = await pool.query(`SELECT tr.id, tr.user_id, tr.trip_id, u.name AS user_name,
    tr.advance_payment, tr.pending_payment FROM temple_attendance tr
    JOIN users u ON u.id = tr.user_id WHERE tr.trip_id = $1 ORDER BY u.name`, [trip]);
  res.json(result.rows);
}

export async function reservationReport(req: Request, res: Response) {
  const params: any[] = [];
  const filters: string[] = [];
  for (const [key, column] of [["trip_id", "tr.trip_id"], ["user_id", "tr.user_id"]]) {
    if (req.query[key]) { params.push(positiveId(req.query[key])); filters.push(`${column} = $${params.length}`); }
  }
  if (req.query.search) { params.push(`%${String(req.query.search).slice(0, 100)}%`); filters.push(`(u.name ILIKE $${params.length} OR to_char(tp.trip_date, 'DD/MM/YYYY') ILIKE $${params.length})`); }
  res.json((await pool.query(reservationSelect + (filters.length ? ` WHERE ${filters.join(" AND ")}` : "") + " ORDER BY tp.trip_date, u.name", params)).rows);
}

async function saveReservation(req: Request, res: Response, editing: boolean) {
  const userId = positiveId(req.body.user_id), tripId = positiveId(req.body.trip_id);
  const id = editing ? positiveId(req.params.id) : null;
  const registered = isoDate(req.body.register_date);
  const due = req.body.due_date ? isoDate(req.body.due_date) : null;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const trip = await client.query("SELECT tt.cost, tt.status, tt.trip_date, tt.archived_at, t.archived_at AS temple_archived_at FROM temple_trips tt JOIN temples t ON t.id=tt.temple_id WHERE tt.id=$1 FOR SHARE OF t,tt", [tripId]);
    if (!trip.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Viaje no encontrado" }); }
    if (!editing && (trip.rows[0].status !== "programado" || trip.rows[0].archived_at || trip.rows[0].temple_archived_at)) throw new InputError("El viaje no está disponible");
    await client.query("SELECT pg_advisory_xact_lock($1, $2)", [userId, tripId]);
    let paidInstallments = 0;
    let previous: any = null;
    if (editing) {
      const current = await client.query("SELECT * FROM temple_attendance WHERE id = $1 FOR UPDATE", [id]);
      if (!current.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Reserva no encontrada" }); }
      previous = current.rows[0];
      const payments = await client.query("SELECT COALESCE(SUM(payment_amount),0) AS total, COUNT(*)::int AS count FROM temple_amortizations WHERE attendance_id = $1", [id]);
      paidInstallments = Number(payments.rows[0].total);
      if (payments.rows[0].count > 0 && (Number(current.rows[0].user_id) !== userId || Number(current.rows[0].trip_id) !== tripId)) throw new InputError("Una reserva con pagos no puede cambiar de miembro o viaje");
    }
    const duplicate = await client.query("SELECT id FROM temple_attendance WHERE user_id = $1 AND trip_id = $2 AND ($3::int IS NULL OR id <> $3)", [userId, tripId, id]);
    if (duplicate.rowCount) throw new InputError("El miembro ya tiene una reserva para ese viaje");
    const balance = reservationBalance(trip.rows[0].cost, req.body.initial_payment ?? req.body.advance_payment ?? 0, paidInstallments);
    const values = [userId, tripId, registered, balance.advance, balance.pending, due];
    const result = editing
      ? await client.query(`UPDATE temple_attendance SET user_id=$1, trip_id=$2, register_date=$3, advance_payment=$4, pending_payment=$5, due_date=$6 WHERE id=$7 RETURNING *`, [...values, id])
      : await client.query(`INSERT INTO temple_attendance (user_id,trip_id,register_date,advance_payment,pending_payment,due_date) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, values);
    if (balance.advance !== 0 || Number(previous?.advance_payment || 0) !== 0 || paidInstallments !== 0) {
      await client.query("INSERT INTO financial_events(actor_id,event_type,reservation_id,details) VALUES($1,$2,$3,$4::jsonb)",
        [(req as any).user.id, editing ? "reservation_updated" : "reservation_created", result.rows[0].id, JSON.stringify({ before: previous, after: result.rows[0], initial_payment: req.body.initial_payment ?? req.body.advance_payment ?? 0 })]);
    }
    await client.query("COMMIT");
    res.status(editing ? 200 : 201).json(result.rows[0]);
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}
export const createReservation = (req: Request, res: Response) => saveReservation(req, res, false);
export const updateReservation = (req: Request, res: Response) => saveReservation(req, res, true);
export async function deleteReservation(req: Request, res: Response) {
  const id = positiveId(req.params.id);
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (reason.length < 5 || reason.length > 1000) throw new InputError("Indica el motivo de cancelación (entre 5 y 1000 caracteres)");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const record = await client.query(`SELECT attendance.id,attendance.user_id,attendance.trip_id,
      attendance.register_date,attendance.due_date,attendance.advance_payment,attendance.pending_payment,
      member.name AS member_name,trip.trip_date,trip.cost
      FROM temple_attendance attendance
      JOIN users member ON member.id=attendance.user_id
      JOIN temple_trips trip ON trip.id=attendance.trip_id
      WHERE attendance.id=$1 FOR UPDATE OF attendance`, [id]);
    if (!record.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Reserva no encontrada" }); }
    const payments = await client.query(`SELECT id,payment_amount,payment_date,payment_type
      FROM temple_amortizations WHERE attendance_id=$1 ORDER BY payment_date,id FOR UPDATE`, [id]);
    const installmentTotal = payments.rows.reduce((sum: number, payment: any) => sum + Number(payment.payment_amount || 0), 0);
    const refundAmount = Math.max(Number(record.rows[0].advance_payment || 0), installmentTotal);
    const cancellation = record.rows[0];
    await client.query("INSERT INTO financial_events(actor_id,event_type,reservation_id,details) VALUES($1,'reservation_refunded_and_deleted',$2,$3::jsonb)", [
      (req as any).user.id,
      id,
      JSON.stringify({
        member_name: cancellation.member_name,
        user_id: cancellation.user_id,
        trip_id: cancellation.trip_id,
        trip_date: cancellation.trip_date,
        register_date: cancellation.register_date,
        total_paid: refundAmount,
        refund_amount: refundAmount,
        reason,
        payments: payments.rows,
      }),
    ]);
    await client.query("DELETE FROM temple_amortizations WHERE attendance_id=$1", [id]);
    await client.query("DELETE FROM temple_attendance WHERE id = $1", [id]);
    await client.query("COMMIT");
    res.json({ message: "Reserva cancelada", memberName: cancellation.member_name, refundAmount });
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}
