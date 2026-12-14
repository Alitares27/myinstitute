import RecordActions from "../components/RecordActions";
import { TABLE_PAGE_SIZE } from "../shared/constants";
import Pagination from "../components/Pagination";
import { ViewRecordButton } from "../components/RecordDetails";
import { confirmAppAction } from "../components/AppDialogHost";
import { isAndroidApp } from "../utils/androidReports";
import FormModal from "../components/FormModal";
import { useSearchParams } from "react-router-dom";
import { usePagedList } from "../hooks/usePagedList";
import { businessDate } from "../utils/utilidadesFecha";
import { useEffect, useState, useMemo } from "react";
import api from "../api";
import {
  IoCalendarOutline,
  IoSearchOutline,
  IoPrintOutline,
  IoAddOutline,
  IoCreateOutline,
  IoTrashOutline,
  IoCheckmarkCircle,
  IoPeopleOutline,
  IoCheckmarkDoneOutline,
} from "react-icons/io5";
import { TbBooks } from "react-icons/tb";
import { formatDate, toYMD } from "../utils/utilidadesFecha";
import { openPrintWindow } from "../utils/utilidadesReportes";
import ReportFilterModal from "../components/ReportFilterModal";
import { Skeleton } from "../components/Esqueleto";
import { TbAlertTriangle } from "react-icons/tb";
import type { AttendanceRecord } from "../interfaces/Attendance";
import type { Student, Course, Topic, SortDirection } from "../interfaces/Common";
import { obtenerEstudiantes, obtenerCursos, obtenerTemas } from "../utils/clienteCache";
import "../styles/Asistencia.css";

const ITEMS_PER_PAGE = TABLE_PAGE_SIZE;
type StudentAttendanceGroup = { id: number; student_id: number; student_name: string; attendance_count: number; latest_date: string };
type AttendanceActionMode = "view" | "edit" | "delete";

export default function Attendance() {

  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [studentRecords, setStudentRecords] = useState<AttendanceRecord[]>([]);
  const [studentRecordsLoading, setStudentRecordsLoading] = useState(false);
  const [studentRecordsError, setStudentRecordsError] = useState("");
  const [attendanceActionMode, setAttendanceActionMode] = useState<AttendanceActionMode>("view");
  const [editing, setEditing] = useState<AttendanceRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [students, setStudents] = useState<Student[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [allTopics, setAllTopics] = useState<Topic[]>([]);
  const [role, setRole] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    student_id: "",
    course_id: "",
    topic_id: "",
    date: businessDate(),
    status: "Present",
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [searchParams] = useSearchParams();
  const [studentFilter, setStudentFilter] = useState(searchParams.get("student_id") || "");
  const [studentRecordsCourseFilter, setStudentRecordsCourseFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [showReportModal, setShowReportModal] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: SortDirection } | null>({
    key: "latest_date",
    direction: "desc",
  });

  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    const token = localStorage.getItem("token");
    if (!token) {
      setError("No hay sesión activa");
      setLoading(false);
      return;
    }

    try {
      const [userRes, stdData, crsData, topData] = await Promise.all([
        Promise.resolve({ data: JSON.parse(localStorage.getItem("user") || "{}") }),
        obtenerEstudiantes(),
        obtenerCursos(),
        obtenerTemas(),
      ]);

      setRole(userRes.data.role);
      setStudents(stdData || []);
      setCourses(crsData || []);
      setAllTopics(topData || []);
    } catch {
      setError("Error al conectar con el servidor");
    } finally {
      setLoading(false);
    }
  };

  const filteredTopics = useMemo(() => {
    if (!form.course_id) return [];
    return allTopics.filter((t) => t.course_id === Number(form.course_id));
  }, [allTopics, form.course_id]);

  const listParams = { page: currentPage, limit: ITEMS_PER_PAGE, student_id: studentFilter || undefined, date: dateFilter || undefined, search: searchQuery || undefined, sort: sortConfig?.key, direction: sortConfig?.direction };
  const page = usePagedList<StudentAttendanceGroup>("/attendance/grouped", listParams);
  const attendance = page.items;
  const currentRecords = attendance;
  const totalPages = Math.max(1, Math.ceil(page.total / ITEMS_PER_PAGE));
  const stats = { totalPresent: 0, uniqueStudents: 0, activeCourses: 0, todayCount: 0, ...page.summary };
  const studentsById = useMemo(() => new Map(students.map(student => [student.id, student])), [students]);
  const studentRecordCourses = useMemo(() => {
    const unique = new Map<number, string>();
    studentRecords.forEach((record) => unique.set(Number(record.course_id), record.course || "Curso"));
    return [...unique.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [studentRecords]);
  const visibleStudentRecords = useMemo(() => studentRecordsCourseFilter
    ? studentRecords.filter((record) => String(record.course_id) === studentRecordsCourseFilter)
    : studentRecords, [studentRecords, studentRecordsCourseFilter]);
  useEffect(() => { if (currentPage > totalPages) setCurrentPage(totalPages); }, [currentPage, totalPages]);

  useEffect(() => {
    if (selectedStudentId == null) return;
    const controller = new AbortController();
    setStudentRecords([]);
    setStudentRecordsError("");
    setStudentRecordsLoading(true);
    api.get<AttendanceRecord[]>(`/attendance/student/${selectedStudentId}/records`, { signal: controller.signal })
      .then(({ data }) => setStudentRecords(data))
      .catch(() => { if (!controller.signal.aborted) setStudentRecordsError("No se pudo cargar el historial del estudiante."); })
      .finally(() => { if (!controller.signal.aborted) setStudentRecordsLoading(false); });
    return () => controller.abort();
  }, [selectedStudentId]);

  function openStudentRecords(studentId: number, mode: AttendanceActionMode) {
    setStudentRecordsCourseFilter("");
    setAttendanceActionMode(mode);
    setSelectedStudentId(studentId);
  }

  function closeStudentRecords() {
    setSelectedStudentId(null);
    setAttendanceActionMode("view");
    setStudentRecords([]);
    setStudentRecordsCourseFilter("");
  }

  const handleSort = (key: string) => {
    setCurrentPage(1);
    setSortConfig((prev) =>
      prev?.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "asc" }
    );
  };

  function openEdit(record: AttendanceRecord) {
    setError(null);
    setEditing(record);
    setForm({
      student_id: String(record.student_id), course_id: String(record.course_id),
      topic_id: String(record.topic_id ?? ""), date: toYMD(record.date), status: record.status,
    });
    setFormOpen(true);
  }

  async function deleteAttendance(record: AttendanceRecord) {
    if (!await confirmAppAction("¿Eliminar esta asistencia?")) return;
    try {
      await api.delete(`/attendance/${record.id}`);
      setStudentRecords((previous) => previous.filter((item) => item.id !== record.id));
      page.refresh();
    } catch {
      alert("No se pudo eliminar la asistencia.");
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (saving) return;
    if (!form.student_id || !form.course_id || (!editing && !form.topic_id)) {
      alert("Por favor completa todos los campos requeridos.");
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await api.put(`/attendance/${editing.id}`, { date: form.date, status: form.status, topic_id: form.topic_id });
      } else {
        await api.post("/attendance", { ...form, status: "Present" });
      }

      page.refresh();

      setFormOpen(false);
      setForm({ ...form, student_id: "", topic_id: "", status: "Present" });
      setEditing(null);
      alert(editing ? "Asistencia actualizada." : "Asistencia registrada exitosamente.");
    } catch (error: any) {
      setError(error.response?.data?.message || "No se pudo guardar la asistencia.");
    } finally {
      setSaving(false);
    }
  };

  const handlePrintAttendanceReport = async (selectedCourseId: string) => {
    const printWindow = isAndroidApp() ? null : window.open("", "_blank"); if (!printWindow && !isAndroidApp()) return;
    try {
      const { data: reportRows } = await api.get<AttendanceRecord[]>("/attendance/report", {
        params: {
          student_id: studentFilter || undefined,
          course_id: selectedCourseId || undefined,
          date: dateFilter || undefined,
          search: searchQuery || undefined,
        }
      });
      const presentRecords = reportRows.filter((a) => a.status === "Present");

      const countsByCourse = presentRecords.reduce((acc, a) => {
        if (!acc[a.course_id]) acc[a.course_id] = {};
        acc[a.course_id][a.student_id] = (acc[a.course_id][a.student_id] || 0) + 1;
        return acc;
      }, {} as Record<number, Record<number, number>>);

      let body = ``;
      const relevantCourses = selectedCourseId
        ? courses.filter((c) => String(c.id) === String(selectedCourseId))
        : courses;

      const allUniqueStudentIds = new Set<number>();
      let hasData = false;

      relevantCourses.forEach((course) => {
        const courseCounts = countsByCourse[course.id];
        if (!courseCounts || Object.keys(courseCounts).length === 0) return;
        hasData = true;

        const courseStudents = Object.keys(courseCounts)
          .map(Number)
          .sort((a, b) => {
            const nameA = studentsById.get(a)?.name || "";
            const nameB = studentsById.get(b)?.name || "";
            return nameA.localeCompare(nameB);
          });

        courseStudents.forEach((id) => allUniqueStudentIds.add(id));

        body += `
        <h2 style="margin-top: 24px; color: #0056cc;">${course.title}</h2>
        <table>
          <thead>
            <tr>
              <th style="width: 60px;">#</th>
              <th>Nombre del Alumno</th>
              <th class="center" style="width: 180px;">Total Asistencias</th>
            </tr>
          </thead>
          <tbody>
      `;

        courseStudents.forEach((studentId, idx) => {
          const studentName = studentsById.get(studentId)?.name || "Desconocido";
          const count = courseCounts[studentId];
          body += `
          <tr>
            <td class="center">${idx + 1}</td>
            <td><strong>${studentName}</strong></td>
            <td class="center"><strong style="color: #34c759;">${count}</strong></td>
          </tr>
        `;
        });

        body += `</tbody></table>`;
      });

      if (hasData) {
        body += `
        <div class="summary-box" style="margin-top: 20px;">
          🎓 <strong>Total general de miembros con asistencia:</strong> ${allUniqueStudentIds.size}
        </div>
      `;
      } else {
        body += `<p style="text-align: center; color: #666; margin-top: 20px;">No hay asistencias registradas para los filtros seleccionados.</p>`;
      }

      const courseObj = courses.find((c) => String(c.id) === String(selectedCourseId));
      const subtitle = courseObj ? `Curso: ${courseObj.title}` : "Todos los Cursos";

      await openPrintWindow(
        "Reporte de Asistencias",
        subtitle,
        body, printWindow
      );
    } catch { printWindow?.close(); setError("No se pudo generar el reporte"); }
  };

  if (loading || (!page.loaded && page.loading)) {
    return (
      <div className="asistencia-page">
        <Skeleton width="240px" height="2rem" />
        <Skeleton width="340px" height="1.1rem" style={{ marginTop: "8px", marginBottom: "1.5rem" }} />
        <div className="asistencia-stats-grid desktop-statistics">
          <Skeleton height="85px" />
          <Skeleton height="85px" />
          <Skeleton height="85px" />
          <Skeleton height="85px" />
        </div>
        <Skeleton height="140px" style={{ marginTop: "1.5rem", borderRadius: "12px" }} />
        <div style={{ marginTop: "2rem" }}>
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} height="50px" style={{ marginBottom: "8px" }} />
          ))}
        </div>
      </div>
    );
  }

  if (error && !formOpen) {
    return (
      <div className="error" style={{ margin: "2rem 0", display: "flex", alignItems: "center", gap: "8px" }}>
        <TbAlertTriangle /> {error}
      </div>
    );
  }

  return (
    <div className="asistencia-page">
      {page.error && <p role="alert">{page.error}</p>}
      {page.loading && page.loaded && <p role="status">Actualizando resultados...</p>}
      <div className="asistencia-header">
        <div className="asistencia-header-info">
          <h1>
            <IoCalendarOutline /> Control de Asistencia
          </h1>
          <p>Registro y seguimiento de asistencia de los miembros a las clases y lecciones</p>
        </div>

        <div className="asistencia-header-actions">
          {(role === "admin" || role === "teacher") && (
            <>
              <button type="button" className="btn primary mobile-header-action mobile-print"
                aria-label="Imprimir" onClick={() => setShowReportModal(true)}>
                <IoPrintOutline aria-hidden="true" /> <span>Imprimir</span>
              </button>
              <button type="button" className="btn primary mobile-add" aria-label="Agregar asistencia"
                onClick={() => setFormOpen(true)}>
                <IoAddOutline className="mobile-only-action-icon" aria-hidden="true" /> <span>Agregar</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="asistencia-stats-grid desktop-statistics">
        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon green">
            <IoCheckmarkDoneOutline />
          </div>
          <div className="asistencia-stat-content">
            <h3>{stats.totalPresent}</h3>
            <p>Asistencias Marcadas</p>
          </div>
        </div>

        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon blue">
            <IoPeopleOutline />
          </div>
          <div className="asistencia-stat-content">
            <h3>{stats.uniqueStudents}</h3>
            <p>Alumnos con Asistencia</p>
          </div>
        </div>

        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon orange">
            <TbBooks />
          </div>
          <div className="asistencia-stat-content">
            <h3>{stats.activeCourses}</h3>
            <p>Cursos Activos</p>
          </div>
        </div>

        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon purple">
            <IoCalendarOutline />
          </div>
          <div className="asistencia-stat-content">
            <h3>{stats.todayCount}</h3>
            <p>Marcadas Hoy</p>
          </div>
        </div>
      </div>

      {(role === "admin" || role === "teacher") && (
        <>
          {formOpen && <FormModal title={editing ? "Editar asistencia" : "Agregar asistencia"} busy={saving} onClose={() => { setEditing(null); setForm({ ...form, student_id: "", topic_id: "", status: "Present" }); setError(null); setFormOpen(false); }}>
            {error && <p role="alert">{error}</p>}
            <form onSubmit={handleSubmit}>
              <div className="asistencia-form-grid">
                <div className="form-group">
                  <label>Estudiante / Miembro:</label>
                  <select
                    required
                    disabled={!!editing || saving}
                    value={form.student_id}
                    onChange={(e) => setForm({ ...form, student_id: e.target.value })}
                  >
                    <option value="">-- Seleccionar Estudiante --</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Curso:</label>
                  <select
                    required
                    disabled={!!editing || saving}
                    value={form.course_id}
                    onChange={(e) => setForm({ ...form, course_id: e.target.value, topic_id: "" })}
                  >
                    <option value="">-- Seleccionar Curso --</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Capítulo / Tema:</label>
                  <select
                    required={!editing}
                    value={form.topic_id}
                    onChange={(e) => setForm({ ...form, topic_id: e.target.value })}
                    disabled={!form.course_id}
                  >
                    <option value="">
                      {form.course_id ? "-- Seleccionar Capítulo --" : "Primero elige un curso"}
                    </option>
                    {filteredTopics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Fecha:</label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    required
                  />
                </div>

                {editing && <label className="form-group">Estado
                  <select value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}>
                    <option value="Present">Presente</option>
                    <option value="Absent">Ausente</option>
                  </select>
                </label>}
                <div className="asistencia-form-actions">
                  <button type="submit" className="btn primary" disabled={saving}>
                    {editing ? "Guardar" : "Marcar"}
                  </button>
                  {!editing && (form.student_id || form.topic_id) && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, student_id: "", topic_id: "", status: "Present" })}
                      className="btn cancel-btn"
                      title="Limpiar"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            </form>
          </FormModal>}
        </>
      )}

      <div className="asistencia-toolbar">
        <div className="asistencia-search-container">
          <IoSearchOutline style={{ color: "var(--text-muted)", fontSize: "1.1rem" }} />
          <input
            type="text"
            placeholder="Buscar por estudiante, curso o capítulo..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)" }}
            >
              ✕
            </button>
          )}
        </div>

        <div className="asistencia-filters">
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setCurrentPage(1);
            }}
            title="Filtrar por fecha"
          />

          {role !== "student" && (
            <select
              value={studentFilter}
              onChange={(e) => {
                setStudentFilter(e.target.value);
                setCurrentPage(1);
              }}
            >
              <option value="">Todos los miembros ({students.length})</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="table-container" tabIndex={0} role="region" aria-label="Tabla de registros de asistencia">
        <table aria-label="Registros de asistencia">
          <thead>
            <tr>
              <th scope="col" onClick={() => handleSort("student_name")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleSort("student_name"); } }} aria-sort={sortConfig?.key === "student_name" ? (sortConfig.direction === "asc" ? "ascending" : "descending") : "none"}>
                Miembro
                <span className="sort-icon">
                  {sortConfig?.key === "student_name" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                </span>
              </th>
              <th scope="col" onClick={() => handleSort("attendance_count")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleSort("attendance_count"); } }} aria-sort={sortConfig?.key === "attendance_count" ? (sortConfig.direction === "asc" ? "ascending" : "descending") : "none"}>
                N° Asistencias
                <span className="sort-icon">
                  {sortConfig?.key === "attendance_count" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                </span>
              </th>
              <th scope="col" onClick={() => handleSort("latest_date")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleSort("latest_date"); } }} aria-sort={sortConfig?.key === "latest_date" ? (sortConfig.direction === "asc" ? "ascending" : "descending") : "none"}>
                Última asistencia
                <span className="sort-icon">
                  {sortConfig?.key === "latest_date" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                </span>
              </th>
              <th scope="col">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {currentRecords.length > 0 ? (
              currentRecords.map((student) => (
                  <tr key={student.student_id}>
                    <td><span className="record-person-name">{student.student_name || "Miembro sin nombre"}</span></td>
                    <td><span className="attendance-count-badge">{student.attendance_count}</span></td>
                    <td>{formatDate(student.latest_date)}</td>
                    <td>
                      <RecordActions>
                        <ViewRecordButton label={`Ver asistencias de ${student.student_name}`} onClick={() => openStudentRecords(student.student_id, "view")} />
                        {(role === "admin" || role === "teacher") && <>
                          <button type="button" className="btn secondary btn-icon" aria-label="Editar asistencia" onClick={() => openStudentRecords(student.student_id, "edit")}><IoCreateOutline aria-hidden="true" /></button>
                          <button type="button" className="btn secondary btn-icon danger-outline" aria-label="Eliminar asistencia" onClick={() => openStudentRecords(student.student_id, "delete")}><IoTrashOutline aria-hidden="true" /></button>
                        </>}
                      </RecordActions>
                    </td>
                  </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", padding: "2.5rem 1rem", color: "var(--text-muted)" }}>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.5rem" }}>
                    <IoCalendarOutline style={{ fontSize: "2rem", opacity: 0.5 }} />
                    <p style={{ margin: 0, fontSize: "0.95rem" }}>No se encontraron registros de asistencia con los filtros seleccionados.</p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Pagination currentPage={currentPage} totalPages={totalPages} onChange={setCurrentPage} />
      {selectedStudentId != null && <FormModal
        title={`${attendanceActionMode === "view" ? "Asistencias de" : attendanceActionMode === "edit" ? "Editar asistencia ·" : "Eliminar asistencia ·"} ${students.find((student) => Number(student.id) === selectedStudentId)?.name || studentRecords[0]?.student || "estudiante"}`}
        onClose={closeStudentRecords}
      >
        {studentRecordsLoading && <p role="status">Cargando asistencias…</p>}
        {studentRecordsError && <p role="alert">{studentRecordsError}</p>}
        {!studentRecordsLoading && !studentRecordsError && studentRecords.length > 0 && <>
          <div className="attendance-details-filter">
            <label htmlFor="attendance-detail-course-filter">Filtrar por curso</label>
            <select id="attendance-detail-course-filter" value={studentRecordsCourseFilter} onChange={(event) => setStudentRecordsCourseFilter(event.target.value)}>
              <option value="">Todos los cursos ({studentRecords.length})</option>
              {studentRecordCourses.map(([courseId, courseName]) => <option key={courseId} value={courseId}>{courseName}</option>)}
            </select>
            <span>{visibleStudentRecords.length} de {studentRecords.length} asistencias</span>
          </div>
          <div className="table-container attendance-details-table">
            <table aria-label="Historial de asistencias del estudiante">
              <thead><tr><th>Fecha</th><th>Curso</th><th>Estado</th><th>Capítulo</th>{attendanceActionMode !== "view" && (role === "admin" || role === "teacher") && <th>Acciones</th>}</tr></thead>
              <tbody>{visibleStudentRecords.map((record) => <tr key={record.id}>
                <td>{formatDate(record.date)}</td>
                <td>{record.course || "—"}</td>
                <td><span className={`status-badge-modern ${record.status === "Present" ? "present" : "absent"}`}>
                  <IoCheckmarkCircle /> {record.status === "Present" ? "Presente" : "Ausente"}
                </span></td>
                <td>{record.topic || "—"}</td>
                {attendanceActionMode !== "view" && (role === "admin" || role === "teacher") && <td><RecordActions>
                  {attendanceActionMode === "edit"
                    ? <button type="button" className="btn secondary btn-icon" aria-label="Editar este registro" onClick={() => { closeStudentRecords(); openEdit(record); }}><IoCreateOutline aria-hidden="true" /></button>
                    : <button type="button" className="btn secondary btn-icon danger-outline" aria-label="Eliminar este registro" onClick={() => void deleteAttendance(record)}><IoTrashOutline aria-hidden="true" /></button>}
                </RecordActions></td>}
              </tr>)}</tbody>
            </table>
          </div>
          {!visibleStudentRecords.length && <p>No hay asistencias para el curso seleccionado.</p>}
        </>}
        {!studentRecordsLoading && !studentRecordsError && !studentRecords.length && <p>Este estudiante no tiene registros de asistencia.</p>}
      </FormModal>}
      {showReportModal && <ReportFilterModal
        title="Imprimir asistencias"
        description="Elige el curso para incluir sus asistencias en el informe."
        label="Curso"
        allLabel="Todos los cursos"
        initialValue=""
        options={courses.map(course => ({ value: String(course.id), label: course.title }))}
        onClose={() => setShowReportModal(false)}
        onPrint={handlePrintAttendanceReport}
      />}
    </div>
  );
}

