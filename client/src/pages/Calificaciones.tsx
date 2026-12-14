import RecordActions from "../components/RecordActions";
import { TABLE_PAGE_SIZE } from "../shared/constants";
import Pagination from "../components/Pagination";
import { ViewRecordButton } from "../components/RecordDetails";
import { IoAddOutline } from "react-icons/io5";
import { isAndroidApp } from "../utils/androidReports";
import FormModal from "../components/FormModal";
import { confirmAppAction } from "../components/AppDialogHost";
import { useSearchParams } from "react-router-dom";
import { usePagedList } from "../hooks/usePagedList";
import { useEffect, useState } from "react";
import api from "../api";
import { IoCreateOutline, IoTrashOutline, IoPrintOutline, IoPeopleOutline, IoSchoolOutline, IoSearchOutline } from "react-icons/io5";
import { FiBarChart2 } from "react-icons/fi";
import { TbBooks } from "react-icons/tb";
import { formatDate } from "../utils/utilidadesFecha";
import { Skeleton } from "../components/Esqueleto";
import { openPrintWindow } from "../utils/utilidadesReportes";
import type { SortConfig } from "../interfaces/Common";
import { obtenerEstudiantes, obtenerCursos } from "../utils/clienteCache";
import "../styles/calificaciones.css";

export default function Grades() {

  const [selectedStudent, setSelectedStudent] = useState<any | null>(null);
  const [studentGrades, setStudentGrades] = useState<any[]>([]);
  const [studentGradesLoading, setStudentGradesLoading] = useState(false);
  const [studentGradesError, setStudentGradesError] = useState("");
  const [studentGradesMode, setStudentGradesMode] = useState<"view" | "edit" | "delete">("view");
  const [formOpen, setFormOpen] = useState(false);
  const [students, setStudents] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [role, setRole] = useState<string>("");
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchParams] = useSearchParams();
  const [filterStudent, setFilterStudent] = useState(searchParams.get("student_id") || "");
  const [filterType, setFilterType] = useState("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const recordsPerPage = TABLE_PAGE_SIZE;
  const [sortConfig, setSortConfig] = useState<SortConfig>(null);
  const [loading, setLoading] = useState(true);

  const [form, setForm] = useState({
    id: "",
    student_id: "",
    course_id: "",
    grade: "",
    grade_type: "examen",
  });

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const meRes = await Promise.resolve({ data: JSON.parse(localStorage.getItem("user") || "{}") });
      setRole(meRes.data.role);


      if (meRes.data.role !== "student") {
        const [sData, cData] = await Promise.all([
          obtenerEstudiantes(),
          obtenerCursos(),
        ]);
        setStudents(sData);
        setCourses(cData);
      }
    } catch {
      setError("Error al sincronizar con el servidor");
    } finally {
      setLoading(false);
    }
  };

  const listParams = { page: currentPage, limit: recordsPerPage, student_id: filterStudent || undefined, grade_type: filterType || undefined, search: searchQuery || undefined, sort: sortConfig?.key, direction: sortConfig?.direction };
  const page = usePagedList<any>("/grades/grouped", listParams);
  const currentRecords = page.items;
  const totalPages = Math.max(1, Math.ceil(page.total / recordsPerPage));
  useEffect(() => { setCurrentPage(1); }, [filterStudent, filterType, searchQuery, sortConfig]);
  useEffect(() => { if (currentPage > totalPages) setCurrentPage(totalPages); }, [currentPage, totalPages]);

  const requestSort = (key: string) => {
    setSortConfig((prev) =>
      prev && prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "asc" }
    );
  };

  useEffect(() => {
    if (!selectedStudent?.student_id) return;
    const controller = new AbortController();
    setStudentGrades([]);
    setStudentGradesError("");
    setStudentGradesLoading(true);
    api.get<any[]>(`/grades/student/${selectedStudent.student_id}/records`, { signal: controller.signal })
      .then(({ data }) => setStudentGrades(data))
      .catch(() => { if (!controller.signal.aborted) setStudentGradesError("No se pudieron cargar las calificaciones del miembro."); })
      .finally(() => { if (!controller.signal.aborted) setStudentGradesLoading(false); });
    return () => controller.abort();
  }, [selectedStudent?.student_id]);

  const openStudentGrades = (student: any, mode: "view" | "edit" | "delete" = "view") => {
    setStudentGradesMode(mode);
    setSelectedStudent(student);
  };

  const closeStudentGrades = () => {
    setSelectedStudent(null);
    setStudentGrades([]);
    setStudentGradesMode("view");
  };

  const resetForm = () => setForm({ id: "", student_id: "", course_id: "", grade: "", grade_type: "examen" });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      if (form.id) {
        await api.put(`/grades/${form.id}`, form);
      } else {
        await api.post("/grades", form);
      }
      setFormOpen(false);
      resetForm();
      page.refresh();
    } catch {
      setError("No se pudo procesar la operación.");
    }
  };

  const handleEditClick = (record: any) => {
    setFormOpen(true);
    setForm({
      id: record.id,
      student_id: record.student_id.toString(),
      course_id: record.course_id.toString(),
      grade: record.grade.toString(),
      grade_type: record.grade_type,
    });
  };

  const handleDelete = async (id: number) => {
    if (!await confirmAppAction("¿Seguro que deseas eliminar esta calificación?")) return;
    try {
      await api.delete(`/grades/${id}`);
      setStudentGrades((current) => current.filter((grade) => Number(grade.id) !== Number(id)));
      page.refresh();
    } catch {
      setError("Error al eliminar el registro.");
    }
  };

  const averageGrade = page.summary.averageGrade == null ? "N/A" : Number(page.summary.averageGrade).toFixed(2);
  const distinctCourses = Number(page.summary.distinctCourses || 0);
  const distinctStudents = Number(page.summary.distinctStudents || page.total || 0);

  const handlePrintGradesReport = async () => {
    const printWindow = isAndroidApp() ? null : window.open("", "_blank"); if (!printWindow && !isAndroidApp()) return;
    try {
      const { data: filteredGrades } = await api.get<any[]>("/grades/report", { params: listParams });
      let body = "";
      const hasData = filteredGrades.length > 0;

      if (hasData) {
        const numericGrades = filteredGrades
          .map((g) => parseFloat(g.grade))
          .filter((val) => !isNaN(val));
        const averageGrade = numericGrades.length > 0
          ? (numericGrades.reduce((a, b) => a + b, 0) / numericGrades.length).toFixed(2)
          : "N/A";

        body += `
        <table>
          <thead>
            <tr>
              ${role !== "student" ? "<th>Estudiante</th>" : ""}
              <th>Curso</th>
              <th class="center">Nota</th>
              <th>Tipo</th>
              <th>Fecha</th>
            </tr>
          </thead>
          <tbody>
      `;

        filteredGrades.forEach((g) => {
          body += `
          <tr>
            ${role !== "student" ? `<td>${g.student_name || "-"}</td>` : ""}
            <td>${g.course_title || "-"}</td>
            <td class="center"><strong>${g.grade}</strong></td>
            <td>${g.grade_type || "-"}</td>
            <td>${formatDate(g.created_at)}</td>
          </tr>
        `;
        });

        body += `
          </tbody>
        </table>
        <div class="summary-box" style="margin-top: 16px;">
          📊 <strong>Total de registros:</strong> ${filteredGrades.length} &nbsp;|&nbsp; <strong>Promedio general:</strong> ${averageGrade}
        </div>
      `;
      } else {
        body += `<p style="text-align: center; color: #666; margin-top: 20px;">No hay calificaciones registradas para los filtros seleccionados.</p>`;
      }

      const studentObj = students.find((s) => s.id.toString() === filterStudent);
      const studentName = filterStudent && studentObj ? studentObj.name : "Todos los miembros";
      const typeLabel = filterType ? filterType : "Todos los tipos";
      const subtitle = role !== "student" ? `Estudiante: ${studentName} | Tipo: ${typeLabel}` : `Tipo: ${typeLabel}`;

      await openPrintWindow(
        "Reporte de Calificaciones",
        subtitle,
        body, printWindow
      );
    } catch { printWindow?.close(); setError("No se pudo generar el reporte"); }
  };

  if (loading || (!page.loaded && page.loading)) {
    return (
      <div className="calificaciones-page">
        {page.error && <p role="alert">{page.error}</p>}
        {page.loading && page.loaded && <p role="status">Actualizando resultados...</p>}
        <div className="calificaciones-header">
          <div className="calificaciones-header-info">
            <h1>
              <span className="page-title-icon">
                <FiBarChart2 />
              </span>
              Calificaciones
            </h1>
            <p>Cargando…</p>
          </div>
          <div className="calificaciones-header-actions">
            <Skeleton width="120px" height="2.5rem" />
          </div>
        </div>

        <div className="asistencia-stats-grid desktop-statistics">
          {Array.from({ length: role !== "student" ? 4 : 3 }).map((_, i) => (
            <div key={i} className="asistencia-stat-card">
              <Skeleton width="48px" height="48px" />
              <div className="asistencia-stat-content" style={{ flex: 1 }}>
                <Skeleton height="1.6rem" width="60px" />
                <Skeleton height="0.9rem" width="100px" style={{ marginTop: "6px" }} />
              </div>
            </div>
          ))}
        </div>

        {role !== "student" && (
          <div className="asistencia-form-card">
            <Skeleton height="1.3rem" width="200px" />
            <div style={{ display: "flex", gap: "10px", marginTop: "1rem" }}>
              <Skeleton height="2.5rem" style={{ flex: 1 }} />
              <Skeleton height="2.5rem" style={{ flex: 1 }} />
              <Skeleton height="2.5rem" style={{ flex: 1 }} />
              <Skeleton height="2.5rem" style={{ flex: 1 }} />
              <Skeleton height="2.5rem" width="110px" />
            </div>
          </div>
        )}

        <div className="asistencia-toolbar">
          <Skeleton height="2.5rem" style={{ flex: 1 }} />
          <Skeleton height="2.5rem" width="140px" />
          <Skeleton height="2.5rem" width="140px" />
        </div>

        <div className="table-container">
          <div style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "1rem" }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} style={{ display: "flex", gap: "1rem", alignItems: "center" }}>
                <Skeleton width="38px" height="38px" />
                <Skeleton height="1rem" style={{ flex: 2 }} />
                <Skeleton height="1rem" style={{ flex: 1 }} />
                <Skeleton height="1rem" style={{ flex: 1 }} />
                <Skeleton height="1rem" style={{ flex: 1 }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="calificaciones-page">
      <div className="calificaciones-header">
        <div className="calificaciones-header-info">
          <h1>
            <span className="page-title-icon">
              <FiBarChart2 />
            </span>
            Calificaciones
          </h1>
          <p>Registro y seguimiento de las calificaciones de los miembros en sus cursos</p>
        </div>
        <div className="calificaciones-header-actions">
          <button
            type="button"
            className="btn secondary mobile-header-action mobile-print" aria-label="Imprimir"
            onClick={handlePrintGradesReport}
            title="Imprimir o Exportar Reporte"
          >
            <IoPrintOutline aria-hidden="true" /> <span>Imprimir</span>
          </button>
          {role !== "student" && (
            <button type="button" className="btn primary mobile-add" aria-label="Agregar calificación"
              onClick={() => setFormOpen(true)}>
              <IoAddOutline className="mobile-only-action-icon" aria-hidden="true" /> <span>Agregar</span>
            </button>
          )}
        </div>
      </div>

      <div className="asistencia-stats-grid desktop-statistics">
        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon blue">
            <IoSchoolOutline />
          </div>
          <div className="asistencia-stat-content">
            <h3>{Number(page.summary.totalGrades ?? page.total)}</h3>
            <p>{role !== "student" ? "Total Calificaciones" : "Mis Calificaciones"}</p>
          </div>
        </div>
        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon green">
            <FiBarChart2 />
          </div>
          <div className="asistencia-stat-content">
            <h3>{averageGrade}</h3>
            <p>Promedio</p>
          </div>
        </div>
        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon orange">
            <TbBooks />
          </div>
          <div className="asistencia-stat-content">
            <h3>{distinctCourses}</h3>
            <p>Cursos Evaluados</p>
          </div>
        </div>
        {role !== "student" && (
          <div className="asistencia-stat-card">
            <div className="asistencia-stat-icon purple">
              <IoPeopleOutline />
            </div>
            <div className="asistencia-stat-content">
              <h3>{distinctStudents}</h3>
              <p>Estudiantes Evaluados</p>
            </div>
          </div>
        )}
      </div>

      {role !== "student" && (
        <>
          {formOpen && <FormModal title={form.id ? "Editar calificación" : "Agregar calificación"} onClose={() => { resetForm(); setError(""); setFormOpen(false); }}>
            {error && <p role="alert">{error}</p>}
            <form onSubmit={handleSubmit}>
              <div className="asistencia-form-grid">
                <div className="form-group">
                  <label>Estudiante / Miembro:</label>
                  <select
                    value={form.student_id}
                    onChange={e => setForm({ ...form, student_id: e.target.value })}
                    required
                  >
                    <option value="">Elegir Estudiante</option>
                    {students.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>Curso:</label>
                  <select
                    value={form.course_id}
                    onChange={e => setForm({ ...form, course_id: e.target.value })}
                    required
                  >
                    <option value="">Elegir Curso</option>
                    {courses.map(c => (
                      <option key={c.id} value={c.id}>{c.title}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>Calificación:</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="0 - 100"
                    value={form.grade}
                    onChange={e => setForm({ ...form, grade: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Tipo:</label>
                  <select
                    value={form.grade_type}
                    onChange={e => setForm({ ...form, grade_type: e.target.value })}
                  >
                    <option value="examen">Examen</option>
                    <option value="Lectura">Lectura</option>
                    <option value="participacion">Participación</option>
                  </select>
                </div>
                <div className="asistencia-form-actions">
                  <button type="submit" className="btn primary">
                    {form.id ? "Actualizar" : "Calificar"}
                  </button>
                </div>
              </div>
            </form>
          </FormModal>}
        </>
      )}

      <div className="asistencia-toolbar">
        <div className="asistencia-search-container">
          <IoSearchOutline style={{ flexShrink: 0, color: "var(--text-muted)" }} />
          <input
            type="text"
            placeholder="Buscar por estudiante o curso…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => setSearchQuery("")}
              aria-label="Limpiar búsqueda"
            >
              ✕
            </button>
          )}
        </div>
        <div className="asistencia-filters">
          {role !== "student" && (
            <select value={filterStudent} onChange={(e) => setFilterStudent(e.target.value)} aria-label="Filtrar por estudiante">
              <option value="">Todos los miembros ({students.length})</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          )}
          <select value={filterType} onChange={(e) => setFilterType(e.target.value)} aria-label="Filtrar por tipo de calificación">
            <option value="">Todos los tipos</option>
            <option value="examen">Examen</option>
            <option value="Lectura">Lectura</option>
            <option value="participacion">Participación</option>
          </select>
        </div>
      </div>

      <div className="table-container" tabIndex={0} role="region" aria-label="Tabla de calificaciones">
        <table aria-label="Calificaciones de estudiantes">
          <thead>
            <tr>
              <th scope="col" onClick={() => requestSort("student_name")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); requestSort("student_name"); } }}>
                Miembro <span className="sort-icon">{sortConfig?.key === "student_name" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}</span>
              </th>
              <th scope="col" onClick={() => requestSort("course_count")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); requestSort("course_count"); } }}>
                Cursos <span className="sort-icon">{sortConfig?.key === "course_count" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}</span>
              </th>
              <th scope="col" onClick={() => requestSort("gpa")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); requestSort("gpa"); } }}>
                Promedio <span className="sort-icon">{sortConfig?.key === "gpa" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}</span>
              </th>
              <th scope="col" onClick={() => requestSort("latest_grade_at")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); requestSort("latest_grade_at"); } }}>
                Última calificación <span className="sort-icon">{sortConfig?.key === "latest_grade_at" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}</span>
              </th>
              <th scope="col">Acciones</th>
            </tr>
          </thead>

          <tbody>
            {currentRecords.length > 0 ? (
              currentRecords.map((student) => (
                <tr key={student.student_id}>
                  <td><span className="record-person-name">{student.student_name || "—"}</span></td>
                  <td>{student.course_count}</td>
                  <td><strong>{Number(student.gpa).toFixed(2)}</strong></td>
                  <td>{formatDate(student.latest_grade_at)}</td>

                  <td>
                    <RecordActions>
                      <ViewRecordButton label={`Ver calificaciones de ${student.student_name}`} onClick={() => openStudentGrades(student, "view")} />
                      {role !== "student" && <>
                        <button className="btn secondary btn-icon" onClick={() => openStudentGrades(student, "edit")} aria-label="Editar"><IoCreateOutline /></button>
                        <button className="btn secondary btn-icon danger-outline" onClick={() => openStudentGrades(student, "delete")} aria-label="Eliminar"><IoTrashOutline /></button>
                      </>}
                    </RecordActions>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5}>Sin registros.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Pagination currentPage={currentPage} totalPages={totalPages} onChange={setCurrentPage} />

      {error && !formOpen && <p>{error}</p>}
      {selectedStudent && <FormModal title={`${studentGradesMode === "view" ? "Calificaciones de" : studentGradesMode === "edit" ? "Editar calificación ·" : "Eliminar calificación ·"} ${selectedStudent.student_name}`} onClose={closeStudentGrades}>
        {studentGradesLoading && <p role="status">Cargando calificaciones…</p>}
        {studentGradesError && <p role="alert">{studentGradesError}</p>}
        {!studentGradesLoading && !studentGradesError && studentGrades.length > 0 && <div className="table-container attendance-details-table">
          <table aria-label={`Calificaciones de ${selectedStudent.student_name}`}>
            <thead><tr><th>Curso</th><th>Nota</th><th>Tipo</th><th>Fecha</th>{studentGradesMode !== "view" && role !== "student" && <th>Acciones</th>}</tr></thead>
            <tbody>{studentGrades.map((grade) => <tr key={grade.id}>
              <td>{grade.course_title || "—"}</td><td><strong>{grade.grade}</strong></td><td>{grade.grade_type}</td><td>{formatDate(grade.created_at)}</td>
              {studentGradesMode !== "view" && role !== "student" && <td><RecordActions>
                {studentGradesMode === "edit"
                  ? <button type="button" className="btn secondary btn-icon" aria-label="Editar esta calificación" onClick={() => { closeStudentGrades(); handleEditClick(grade); }}><IoCreateOutline aria-hidden="true" /></button>
                  : <button type="button" className="btn secondary btn-icon danger-outline" aria-label="Eliminar esta calificación" onClick={() => void handleDelete(grade.id)}><IoTrashOutline aria-hidden="true" /></button>}
              </RecordActions></td>}
            </tr>)}</tbody>
          </table>
        </div>}
        {!studentGradesLoading && !studentGradesError && !studentGrades.length && <p>Este miembro no tiene calificaciones registradas.</p>}
      </FormModal>}
    </div>
  );
}
