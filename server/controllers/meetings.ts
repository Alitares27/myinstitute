import { isoDate, positiveId, InputError } from "../utils/validation";
import { AuthRequest } from "../middleware/auth";
import { Request, Response } from "express";
import { pool } from "../models/db";

const VALID_MEETING_STATUSES = ["scheduled", "completed", "cancelled", "programado", "completado", "cancelado"];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export async function getMeetings(req: AuthRequest, res: Response) {
    try {
        const params: any[] = [req.user?.role, req.user?.id];
        const filters = [`($1 = 'admin' OR m.created_by = $2 OR EXISTS (
                SELECT 1 FROM meeting_attendees own WHERE own.meeting_id = m.id AND own.user_id = $2
            ))`];
        if (req.query.from) {
            params.push(isoDate(req.query.from));
            filters.push(`m.meeting_date >= $${params.length}::date`);
        }
        if (req.query.to) {
            params.push(isoDate(req.query.to));
            filters.push(`m.meeting_date <= $${params.length}::date`);
        }
        const result = await pool.query(`
            SELECT
                m.*,
                u.name AS created_by_name,
                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object(
                                'id', us.id,
                                'name', us.name,
                                'email', us.email,
                                'role', us.role,
                                'status', ma.status
                            )
                        )
                        FROM meeting_attendees ma
                        JOIN users us ON us.id = ma.user_id
                        WHERE ma.meeting_id = m.id
                    ),
                    '[]'::json
                ) AS attendees
            FROM meetings m
            LEFT JOIN users u ON u.id = m.created_by
            WHERE ${filters.join(" AND ")}
            ORDER BY
                m.meeting_date DESC,
                m.start_time DESC
        `, params);

        res.json(result.rows);

    } catch (err: any) {
        if (err instanceof InputError) return res.status(err.status).json({ message: err.message });
        console.error("Error en getMeetings:", err.message);
        res.status(500).json({
            message: "Error obteniendo consejos"
        });
    }
}

export async function getMeeting(req: AuthRequest, res: Response) {
    try {
        const id = positiveId(req.params.id);

        const result = await pool.query(
            `
            SELECT
                m.*,
                u.name AS created_by_name,
                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object(
                                'id', us.id,
                                'name', us.name,
                                'email', us.email,
                                'role', us.role,
                                'status', ma.status
                            )
                        )
                        FROM meeting_attendees ma
                        JOIN users us ON us.id = ma.user_id
                        WHERE ma.meeting_id = m.id
                    ),
                    '[]'::json
                ) AS attendees
            FROM meetings m
            LEFT JOIN users u ON u.id = m.created_by
            WHERE m.id = $1 AND ($2 = 'admin' OR m.created_by = $3 OR EXISTS (SELECT 1 FROM meeting_attendees own WHERE own.meeting_id = m.id AND own.user_id = $3))
            `,
            [id, req.user?.role, req.user?.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "Consejo no encontrado"
            });
        }

        res.json(result.rows[0]);

    } catch (err: any) {
        if (err instanceof InputError) return res.status(err.status).json({ message: err.message });
        console.error("Error en getMeeting:", err.message);
        res.status(500).json({
            message: "Error obteniendo consejo"
        });
    }
}

function validateMeetingBody(body: any) {
    const { title, meeting_date, start_time, end_time, topics, notes, status, attendees } = body ?? {};
    if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
        throw new InputError("El título es obligatorio (máximo 200 caracteres)");
    }
    const validDate = isoDate(typeof meeting_date === "string" ? meeting_date.slice(0, 10) : meeting_date);
    if (typeof start_time !== "string" || !TIME_RE.test(start_time)) {
        throw new InputError("La hora de inicio es obligatoria y debe tener formato HH:MM");
    }
    if (end_time != null && end_time !== "" && (typeof end_time !== "string" || !TIME_RE.test(end_time))) {
        throw new InputError("La hora de fin debe tener formato HH:MM");
    }
    if (typeof topics !== "string" || !topics.trim()) {
        throw new InputError("Los temas son obligatorios");
    }
    const normalizedStatus = status ? String(status) : "scheduled";
    if (!VALID_MEETING_STATUSES.includes(normalizedStatus)) {
        throw new InputError("Estado de consejo inválido");
    }
    const parsedAttendees = Array.isArray(attendees) ? attendees.map(item => {
        const userId = positiveId(typeof item === "number" ? item : item?.id);
        const attStatus = typeof item?.status === "string" && item.status.trim() ? item.status.trim().slice(0, 30) : "pending";
        return { userId, status: attStatus };
    }) : [];
    return {
        title: title.trim(),
        meeting_date: validDate,
        start_time,
        end_time: end_time || null,
        topics: topics.trim(),
        notes: typeof notes === "string" && notes.trim() ? notes.trim() : null,
        status: normalizedStatus,
        attendees: parsedAttendees,
    };
}

export async function createMeeting(req: Request, res: Response) {
    const client = await pool.connect();

    try {
        const authReq = req as any;
        const created_by = authReq.user?.id;

        if (!created_by) {
            return res.status(401).json({ message: "Usuario no autenticado" });
        }

        const data = validateMeetingBody(req.body);

        await client.query("BEGIN");

        const meeting = await client.query(
            `
            INSERT INTO meetings
            (
                title,
                meeting_date,
                start_time,
                end_time,
                topics,
                notes,
                status,
                created_by
            )
            VALUES
            ($1,$2,$3,$4,$5,$6,$7,$8)
            RETURNING *
            `,
            [
                data.title,
                data.meeting_date,
                data.start_time,
                data.end_time,
                data.topics,
                data.notes,
                data.status,
                created_by
            ]
        );

        const meetingId = meeting.rows[0].id;

        if (data.attendees.length > 0) {
            const values: any[] = [];
            const placeholders = data.attendees.map((item, idx) => {
                const base = idx * 3;
                values.push(meetingId, item.userId, item.status);
                return `($${base + 1}, $${base + 2}, $${base + 3})`;
            }).join(", ");

            await client.query(
                `INSERT INTO meeting_attendees (meeting_id, user_id, status) VALUES ${placeholders}`,
                values
            );
        }

        await client.query("COMMIT");

        res.status(201).json(meeting.rows[0]);

    } catch (err: any) {
        await client.query("ROLLBACK");
        if (err instanceof InputError) return res.status(err.status).json({ message: err.message });
        if (err.code === "23503") return res.status(400).json({ message: "Uno de los participantes seleccionados no existe" });
        console.error("Error en createMeeting:", err.message);
        res.status(500).json({
            message: "Error creando consejo"
        });
    } finally {
        client.release();
    }
}

export async function updateMeeting(req: Request, res: Response) {
    const client = await pool.connect();

    try {
        const id = positiveId(req.params.id);
        const data = validateMeetingBody(req.body);

        await client.query("BEGIN");

        const updated = await client.query(
            `
            UPDATE meetings
            SET
                title=$1,
                meeting_date=$2,
                start_time=$3,
                end_time=$4,
                topics=$5,
                notes=$6,
                status=$7
            WHERE id=$8 RETURNING id
            `,
            [
                data.title,
                data.meeting_date,
                data.start_time,
                data.end_time,
                data.topics,
                data.notes,
                data.status,
                id
            ]
        );

        if (!updated.rowCount) {
            await client.query("ROLLBACK");
            return res.status(404).json({ message: "Consejo no encontrado" });
        }

        await client.query(
            `
            DELETE FROM meeting_attendees
            WHERE meeting_id=$1
            `,
            [id]
        );

        if (data.attendees.length > 0) {
            const values: any[] = [];
            const placeholders = data.attendees.map((item, idx) => {
                const base = idx * 3;
                values.push(id, item.userId, item.status);
                return `($${base + 1}, $${base + 2}, $${base + 3})`;
            }).join(", ");

            await client.query(
                `INSERT INTO meeting_attendees (meeting_id, user_id, status) VALUES ${placeholders}`,
                values
            );
        }

        await client.query("COMMIT");

        res.json({
            message: "Consejo actualizado"
        });

    } catch (err: any) {
        await client.query("ROLLBACK");
        if (err instanceof InputError) return res.status(err.status).json({ message: err.message });
        if (err.code === "23503") return res.status(400).json({ message: "Uno de los participantes seleccionados no existe" });
        console.error("Error en updateMeeting:", err.message);
        res.status(500).json({
            message: "Error actualizando consejo"
        });
    } finally {
        client.release();
    }
}

export async function deleteMeeting(req: Request, res: Response) {
    try {
        const id = positiveId(req.params.id);
        const deleted = await pool.query(
            `
            DELETE FROM meetings
            WHERE id=$1 RETURNING id
            `,
            [id]
        );

        if (!deleted.rowCount) return res.status(404).json({ message: "Consejo no encontrado" });
        res.json({
            message: "Consejo eliminado"
        });

    } catch (err: any) {
        if (err instanceof InputError) return res.status(err.status).json({ message: err.message });
        console.error("Error en deleteMeeting:", err.message);
        res.status(500).json({
            message: "Error eliminando consejo"
        });
    }
}
