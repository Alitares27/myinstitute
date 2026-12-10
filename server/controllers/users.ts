import type { Module } from "../utils/roles";
import { Request, Response } from "express";
import bcrypt from "bcryptjs"
import jwt from "jsonwebtoken";
import { pool } from "../models/db";
import { AuthRequest, sessionFingerprint } from "../middleware/auth";

function generateToken(id: number, role: string, passwordHash: string, tokenVersion = 1, permissions: Module[] = []): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET not defined");
  return jwt.sign({ id, role, tokenVersion, permissions, session: sessionFingerprint(passwordHash) }, secret, { expiresIn: "1h" });
}

export async function registerUser(req: Request, res: Response) {
  const client = await pool.connect();
  try {
    const { name, email, password, telefono, document } = req.body;

    const role = "student";
    if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
      return res.status(400).json({ message: "Nombre inválido (máximo 100 caracteres)" });
    }
    if (typeof email !== "string" || !email.trim() || email.trim().length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ message: "Correo inválido" });
    }
    if (typeof password !== "string" || password.length < 6 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ message: "La contraseña debe tener entre 6 caracteres y 72 bytes" });
    }
    if (telefono != null && (typeof telefono !== "string" || telefono.trim().length > 30)) {
      return res.status(400).json({ message: "Teléfono inválido (máximo 30 caracteres)" });
    }
    let normalizedDocument: string | null = null;
    if (document != null && document !== "") {
      const docValue = String(document).trim();
      if (!/^\d{1,19}$/.test(docValue) || BigInt(docValue) > 9223372036854775807n) {
        return res.status(400).json({ message: "Documento inválido" });
      }
      normalizedDocument = docValue;
    }

    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPhone = typeof telefono === "string" && telefono.trim() ? telefono.trim() : null;

    const existing = await client.query("SELECT id FROM users WHERE LOWER(email) = $1", [normalizedEmail]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ message: "El correo ya está registrado" });
    }

    if (normalizedDocument) {
      const existingDoc = await client.query("SELECT id FROM users WHERE document = $1", [normalizedDocument]);
      if (existingDoc.rows.length > 0) {
        return res.status(400).json({ message: "El número de documento ya está registrado" });
      }
    }

    const hash = await bcrypt.hash(password, 10);

    await client.query("BEGIN");

    const userResult = await client.query(
      "INSERT INTO users (name, email, password, telefono, role, document) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, name, email, telefono, role, document",
      [normalizedName, normalizedEmail, hash, normalizedPhone, role, normalizedDocument]
    );

    const user = userResult.rows[0];

    await client.query("INSERT INTO students (user_id) VALUES ($1)", [user.id]);

    await client.query("COMMIT");

    const token = generateToken(user.id, user.role, hash);
    return res.status(201).json({ token, user: { ...user, permissions: [] } });
  } catch (err: any) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      console.error("❌ Error running rollback in registerUser:", rollbackErr);
    }
    if (err?.code === "23505") {
      return res.status(409).json({ message: "El correo o documento ya está registrado" });
    }
    console.error("❌ Error en registerUser:", err);
    return res.status(500).json({ message: "Error al registrar miembro" });
  } finally {
    client.release();
  }
}

export async function loginUser(req: Request, res: Response) {
  try {
    const { email, password } = req.body;
    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({ message: "Correo y contraseña requeridos" });
    }
    const result = await pool.query(
      "SELECT * FROM users WHERE LOWER(email) = $1",
      [email.trim().toLowerCase()]
    );

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({ message: "Credenciales inválidas" });
    }

    const validPassword = await bcrypt.compare(password, user.password);

    if (!validPassword) {
      return res.status(401).json({ message: "Credenciales inválidas" });
    }

    const token = generateToken(user.id, user.role, user.password, Number(user.token_version), user.permissions);

    const safeUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      telefono: user.telefono,
      role: user.role,
      permissions: user.permissions ?? [],
      document: user.document,
    };

    res.json({ token, user: safeUser });
  } catch (err: any) {
    console.error("❌ Error en login:", err);
    res.status(500).json({ message: "Error al iniciar sesión" });
  }
}


export async function getProfile(req: AuthRequest, res: Response) {
  try {
    const userId = req.user?.id;
    const result = await pool.query(
      "SELECT id, name, email, telefono, role, document FROM users WHERE id = $1",
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Miembro no encontrado" });
    }

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ message: "Error al obtener perfil" });
  }
}

