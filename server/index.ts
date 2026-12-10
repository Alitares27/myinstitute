import { offlineIdempotency } from "./middleware/idempotency";
import { configureProxy } from "./middleware/loginLimits";
import * as dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import { pool } from "./models/db";
import users from "./routes/users";
import students from "./routes/students";
import teachers from "./routes/teachers";
import courses from "./routes/courses";
import enrollments from "./routes/enrollments";
import attendance from "./routes/attendance";
import grades from "./routes/grades";
import auth from "./routes/auth";
import dashboard from "./routes/dashboard";
import topicRoutes from "./routes/topics";
import templesRoutes from "./routes/temples";
import templeTripsRoutes from "./routes/templeTrips";
import tripReservationsRoutes from "./routes/tripReservations";
import templeAmortizationsRoutes from "./routes/templeAmortizations";
import meetingsRoutes from "./routes/meetings";

import agendasRoutes from "./routes/agendas";
import speakersRoutes from "./routes/speakers";
import temasRoutes from "./routes/temas";
import activitiesRoutes from "./routes/activities";
import notificationsRoutes from "./routes/notifications";


const app = express();
configureProxy(app);

app.use(helmet());
app.use(compression());

app.use(cors({
  origin: [
    ...(process.env.NODE_ENV === "production" || process.env.RENDER === "true" ? [] : ["http://localhost:5173", "http://localhost:5174"]),
    "https://gestionar-three.vercel.app",
    "https://localhost"
  ],
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Offline-Queue-Id"],
  optionsSuccessStatus: 200
}));

app.use(express.json({ limit: "1mb", inflate: false }));
app.use(express.urlencoded({ extended: false, inflate: false, limit: "1mb" }));

app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, private");
  res.once("finish", () => {
    const actor = (req as import("./middleware/auth").AuthRequest).user?.id;
    if (res.statusCode !== 403 || !actor) return;
    void pool.query("INSERT INTO security_events(actor_id, action, outcome, module) VALUES ($1,$2,'denied',$3)",
      [actor, req.method, res.locals.securityModule ?? null])
      .catch(error => console.error("No se pudo registrar el acceso denegado:", error.code));
  });
  next();
});
app.use("/api", offlineIdempotency);
app.use("/api/users", users);
app.use("/api/students", students);
app.use("/api/teachers", teachers);
app.use("/api/courses", courses);
app.use("/api/enrollments", enrollments);
app.use("/api/attendance", attendance);
app.use("/api/grades", grades);
app.use("/api", auth);
app.use("/api", dashboard);
app.use("/api/topics", topicRoutes);
app.use("/api/temples", templesRoutes);
app.use("/api/temple-trips", templeTripsRoutes);
app.use("/api/trip-reservations", tripReservationsRoutes);
app.use("/api/temple-amortizations", templeAmortizationsRoutes);
app.use("/api/agendas", agendasRoutes);
app.use("/api/speakers", speakersRoutes);
app.use("/api/temas", temasRoutes);
app.use("/api/meetings", meetingsRoutes);
app.use("/api/activities", activitiesRoutes);
app.use("/api/notifications", notificationsRoutes);

app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});

app.use(
  (err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if(err.code==='23514'&&['users_role_check','gestionar_user_role'].includes(err.constraint)){
      console.error("La base de datos conserva una restricción de roles desactualizada.");
      return res.status(503).json({message:"La configuración de roles está desactualizada. Actualiza las migraciones del servidor."});
    }
    if (!err.status || err.status >= 500) console.error("❌ Error en Servidor:", err.stack);
    res.status(err.status || 500).json({
      message: err.status && err.status < 500 ? err.message : "Error interno del servidor"
    });
  }
);

app.use("*", (req, res) => {
  res.status(404).json({ message: "Endpoint no encontrado" });
});

async function startServer() {
  try {
    if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is required");
    const dbCheck = await pool.query("SELECT NOW(), token_version, permissions FROM users LIMIT 1");
    console.log("✅ DB Conectada:", dbCheck.rows[0]?.now || new Date());

    const PORT = process.env.PORT || 5000;
    const server = app.listen(PORT, () => {
      const address=server.address();
      const actualPort=address && typeof address!=="string"?address.port:PORT;
      console.log(`🚀 Servidor corriendo en puerto ${actualPort}`);
      console.log(`📍 URL: http://localhost:${actualPort}`);
      console.log(`✅ CORS habilitado para gestionar-three.vercel.app`);
    });
    return server;
  } catch (err) {
    console.error("❌ Error Crítico de DB:", err);
    process.exit(1);
  }
}

if (require.main === module) startServer();

export { app, startServer };

process.on("unhandledRejection", (reason) => {
  console.error("❌ Unhandled Rejection:", reason);
});
