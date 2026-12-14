import RecordActions from "../components/RecordActions";
import { ViewRecordButton } from "../components/RecordDetails";
import { TABLE_PAGE_SIZE } from "../shared/constants";
import Pagination from "../components/Pagination";
import { useTablePagination } from "../hooks/useTablePagination";
import FormModal from "../components/FormModal";
import { confirmAppAction } from "../components/AppDialogHost";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import api from "../api";
import {
  IoCreateOutline,
  IoTrashOutline,
  IoSearchOutline,
  IoPrintOutline,
  IoAddOutline,
  IoPeopleOutline,
  IoSchoolOutline,
  IoClipboardOutline,
} from "react-icons/io5";
import { TbBooks, TbList, TbCertificate } from "react-icons/tb";
import { Skeleton } from "../components/Esqueleto";
import { formatDate } from "../utils/utilidadesFecha";
import { openPrintWindow } from "../utils/utilidadesReportes";
import type { SortConfig } from "../interfaces/Common";
import { obtenerEstudiantes, obtenerCursos, invalidarCursos } from "../utils/clienteCache";
import "../styles/Inscripciones.css";

const ITEMS_PER_PAGE = TABLE_PAGE_SIZE;

export default function Enrollments() {
  const location = useLocation();
  const navigate = useNavigate();
  const [formOpen, setFormOpen] = useState(false);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [form, setForm] = useState({
    id: "",
    student_id: "",
    course_id: "",
  });

  const [role, setRole] = useState<string>("");

  const [searchQuery, setSearchQuery] = useState("");
  const [searchParams] = useSearchParams();
  const [studentFilter, setStudentFilter] = useState<string>(searchParams.get("student_id") || "");
  const [courseFilter, setCourseFilter] = useState<string>("");
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [studentModalMode, setStudentModalMode] = useState<"view" | "edit" | "delete">("view");

  const [currentPage, setCurrentPage] = useState(1);
  const [sortConfig, setSortConfig] = useState<SortConfig>({ key: "student_name", direction: "asc" });

  const [showCursosModal, setShowCursosModal] = useState(false);
  const [cursoTitle, setCursoTitle] = useState("");
  const [editingCursoId, setEditingCursoId] = useState<number | null>(null);
  const [cursoError, setCursoError] = useState<string | null>(null);

  const [selectedCurso, setSelectedCurso] = useState<any | null>(null);
  const [topics, setTopics] = useState<any[]>([]);
  const topicPage = useTablePagination(topics, selectedCurso?.id);
  const [loadingTopics, setLoadingTopics] = useState(false);
  const [topicForm, setTopicForm] = useState({ title: "", description: "", order_index: "" });
  const [editingTopicId, setEditingTopicId] = useState<number | null>(null);
  const [topicError, setTopicError] = useState<string | null>(null);

  useEffect(() => {
    if (location.state?.openCourseManager) {
      setShowCursosModal(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.key, location.pathname, location.state, navigate]);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("token");
      if (!token) {
        setLoading(false);
        return;
      }

      const user = JSON.parse(localStorage.getItem("user") || "{}");
      setRole(user.role || "");

      const [enRes, stData, crData] = await Promise.all([
        api.get("/enrollments"),
        obtenerEstudiantes(),
        obtenerCursos(),
      ]);

      setEnrollments(enRes.data || []);
      setStudents(stData || []);
      setCourses(crData || []);
    } catch {
      console.error("Error al cargar datos de matrículas");
    } finally {
      setLoading(false);
    }
  };

  const handleSort = (key: string) => {
    setSortConfig((prev) => {
      if (prev?.key === key) {
        return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
      }
      return { key, direction: "asc" };
    });
  };

  const stats = useMemo(() => {
    const totalEnrollments = enrollments.length;
    const uniqueStudents = new Set(enrollments.map((e) => Number(e.student_id))).size;
    const activeCourses = new Set(enrollments.map((e) => Number(e.course_id))).size;
    const totalCourses = courses.length;

    return {
      totalEnrollments,
      uniqueStudents,
      activeCourses,
      totalCourses,
    };
  }, [enrollments, courses]);

  const filteredEnrollments = useMemo(() => {
    let data = enrollments;

    if (studentFilter) {
      data = data.filter((e) => String(e.student_id) === String(studentFilter));
    }

    if (courseFilter) {
      data = data.filter((e) => String(e.course_id) === String(courseFilter));
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      data = data.filter((e) => {
        const student = students.find((s) => Number(s.id) === Number(e.student_id));
        const course = courses.find((c) => Number(c.id) === Number(e.course_id));
        const studentName = (student?.name || "").toLowerCase();
        const studentEmail = (student?.email || "").toLowerCase();
        const courseTitle = (course?.title || "").toLowerCase();
        return studentName.includes(q) || studentEmail.includes(q) || courseTitle.includes(q);
      });
    }

    return data;
  }, [enrollments, role, studentFilter, courseFilter, searchQuery, students, courses]);

  const groupedEnrollments = useMemo(() => {
    const groups = new Map<number, { studentId: number; studentName: string; enrollments: any[] }>();
    filteredEnrollments.forEach((enrollment) => {
      const studentId = Number(enrollment.student_id);
      if (!groups.has(studentId)) {
        const student = students.find((item) => Number(item.id) === studentId);
        groups.set(studentId, { studentId, studentName: student?.name || "Miembro sin nombre", enrollments: [] });
      }
      groups.get(studentId)!.enrollments.push(enrollment);
    });

    const { key, direction } = sortConfig ?? { key: "student_name", direction: "asc" as const };
    const rows = [...groups.values()];
    return rows.sort((a, b) => {
      const aValue = key === "course_title"
        ? a.enrollments.map((en) => courses.find((course) => Number(course.id) === Number(en.course_id))?.title || "").sort().join(", ")
        : a.studentName;
      const bValue = key === "course_title"
        ? b.enrollments.map((en) => courses.find((course) => Number(course.id) === Number(en.course_id))?.title || "").sort().join(", ")
        : b.studentName;
      const comparison = aValue.localeCompare(bValue);
      return direction === "asc" ? comparison : -comparison;
    });
  }, [filteredEnrollments, sortConfig, students, courses]);

  const allCoursesForSelectedStudent = useMemo(() => {
    if (selectedStudentId == null) return [];
    return enrollments
      .filter((enrollment) => Number(enrollment.student_id) === selectedStudentId)
      .sort((a, b) => String(b.enrollment_date || "").localeCompare(String(a.enrollment_date || "")));
  }, [enrollments, selectedStudentId]);

  const selectedStudent = selectedStudentId == null
    ? null
    : students.find((student) => Number(student.id) === selectedStudentId) ?? null;

  const openStudentModal = (studentId: number, mode: "view" | "edit" | "delete") => {
    setStudentModalMode(mode);
    setSelectedStudentId(studentId);
  };

  const totalPages = Math.ceil(groupedEnrollments.length / ITEMS_PER_PAGE) || 1;
  const paginatedEnrollments = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return groupedEnrollments.slice(start, start + ITEMS_PER_PAGE);
  }, [groupedEnrollments, currentPage]);

  const resetForm = () => {
    setForm({ id: "", student_id: "", course_id: "" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.student_id || !form.course_id) {
      alert("Por favor selecciona un estudiante y un curso.");
      return;
    }

    try {
      if (form.id) {
        const res = await api.put(`/enrollments/${form.id}`, {
          student_id: form.student_id,
          course_id: form.course_id,
        });
        setEnrollments((prev) => prev.map((e) => (e.id === form.id ? res.data : e)));
        setFormOpen(false);
        resetForm();
        alert("Matrícula actualizada exitosamente.");
      } else {
        const res = await api.post("/enrollments", {
          student_id: form.student_id,
          course_id: form.course_id,
        });
        setEnrollments((prev) => [...prev, res.data]);
        setFormOpen(false);
        resetForm();
        alert("Matrícula registrada exitosamente.");
      }
    } catch {
      alert("No se pudo procesar la matrícula. Es posible que el miembro ya esté matriculado en este curso.");
    }
  };

  const handleEdit = (en: any) => {
    setFormOpen(true);
    setForm({
      id: en.id,
      student_id: String(en.student_id),
      course_id: String(en.course_id),
    });
  };

  const handleDelete = async (id: string | number) => {
    if (!await confirmAppAction("¿Seguro que deseas eliminar esta matrícula?")) return;
    try {
      await api.delete(`/enrollments/${id}`);
      setEnrollments((prev) => prev.filter((e) => e.id !== id));
    } catch {
      alert("Error al eliminar la matrícula");
    }
  };

  const handleAddCurso = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cursoTitle.trim()) return;
    try {
      if (editingCursoId !== null) {
        const res = await api.put(`/courses/${editingCursoId}`, { title: cursoTitle.trim() });
        setCourses((prev) => prev.map((c) => (c.id === editingCursoId ? { ...c, ...res.data } : c)));
      } else {
        const res = await api.post("/courses", { title: cursoTitle.trim() });
        setCourses((prev) => [...prev, res.data].sort((a, b) => a.title.localeCompare(b.title)));
      }
      setCursoTitle("");
      setEditingCursoId(null);
      setCursoError(null);
      invalidarCursos();
    } catch {
      setCursoError("Error al guardar el curso");
    }
  };

  const handleEditCurso = (c: any) => {
    setEditingCursoId(c.id);
    setCursoTitle(c.title);
    setCursoError(null);
  };

  const handleDeleteCurso = async (id: number) => {
    if (!await confirmAppAction("¿Eliminar este curso? Se cancelarán las matrículas asociadas.")) return;
    try {
      await api.delete(`/courses/${id}`);
      invalidarCursos();
      setCourses((prev) => prev.filter((c) => c.id !== id));
      setEnrollments((prev) => prev.filter((e) => Number(e.course_id) !== id));
    } catch {
      setCursoError("Error al eliminar el curso");
    }
  };

  const loadTopics = async (courseId: number) => {
    setLoadingTopics(true);
    setTopicError(null);
    try {
      const res = await api.get(`/courses/${courseId}/topics`);
      setTopics(res.data || []);
    } catch {
      setTopicError("Error al cargar los temas");
    } finally {
      setLoadingTopics(false);
    }
  };

  const handleOpenTopics = (curso: any) => {
    setSelectedCurso(curso);
    setTopicForm({ title: "", description: "", order_index: "" });
    setEditingTopicId(null);
    setTopics([]);
    loadTopics(curso.id);
  };

  const handleCloseTopics = () => {
    setSelectedCurso(null);
    setTopics([]);
    setTopicForm({ title: "", description: "", order_index: "" });
    setEditingTopicId(null);
    setTopicError(null);
  };

  const handleTopicSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCurso || !topicForm.title.trim()) return;
    try {
      if (editingTopicId !== null) {
        const res = await api.put(`/topics/${editingTopicId}`, {
          title: topicForm.title.trim(),
          description: topicForm.description.trim(),
          order_index: topicForm.order_index ? Number(topicForm.order_index) : 0,
        });
        setTopics((prev) => prev.map((t) => (t.id === editingTopicId ? { ...t, ...res.data } : t)));
      } else {
        const res = await api.post("/topics", {
          course_id: selectedCurso.id,
          title: topicForm.title.trim(),
          description: topicForm.description.trim(),
          order_index: topicForm.order_index ? Number(topicForm.order_index) : 0,
        });
        setTopics((prev) => [...prev, res.data]);
      }
      setTopicForm({ title: "", description: "", order_index: "" });
      setEditingTopicId(null);
      setTopicError(null);
    } catch {
      setTopicError("Error al guardar el tema");
    }
  };

  const handleEditTopic = (t: any) => {
    setEditingTopicId(t.id);
    setTopicForm({
      title: t.title || "",
      description: t.description || "",
      order_index: t.order_index != null ? String(t.order_index) : "",
    });
    setTopicError(null);
  };

  const handleDeleteTopic = async (id: number) => {
    if (!await confirmAppAction("¿Eliminar este tema?")) return;
    try {
      await api.delete(`/topics/${id}`);
      setTopics((prev) => prev.filter((t) => t.id !== id));
    } catch {
      setTopicError("Error al eliminar el tema");
    }
  };

  const handlePrintEnrollmentsReport = () => {
    const relevantCourses = courseFilter
      ? courses.filter((c) => String(c.id) === String(courseFilter))
      : courses;

    const relevantEnrollments = filteredEnrollments;
    const allUniqueStudentIds = new Set<number>();
    let hasData = false;
    let body = "";

    relevantCourses.forEach((course) => {
      const courseEnrollments = relevantEnrollments.filter((e) => Number(e.course_id) === Number(course.id));
      if (courseEnrollments.length === 0) return;
      hasData = true;

      const courseStudents = courseEnrollments
        .map((e) => Number(e.student_id))
        .filter((id, idx, arr) => arr.indexOf(id) === idx)
        .sort((a, b) => {
          const nameA = students.find((s) => s.id === a)?.name || "";
          const nameB = students.find((s) => s.id === b)?.name || "";
          return nameA.localeCompare(nameB);
        });

      courseStudents.forEach((id) => allUniqueStudentIds.add(id));

      body += `
        <h2 style="margin-top: 24px; color: #0056cc;">${course.title} ${course.teacher_name ? `<span style="font-size: 0.8em; color: #666; font-weight: normal;">(Maestro: ${course.teacher_name})</span>` : ""}</h2>
        <table>
          <thead>
            <tr>
              <th style="width: 60px;">#</th>
              <th>Nombre del Alumno</th>
              <th>Contacto</th>
            </tr>
          </thead>
          <tbody>
      `;

      courseStudents.forEach((studentId, idx) => {
        const student = students.find((s) => s.id === studentId);
        const studentName = student?.name || "Desconocido";
        const studentContact = student?.email || student?.telefono || "-";
        body += `
          <tr>
            <td class="center">${idx + 1}</td>
            <td><strong>${studentName}</strong></td>
            <td>${studentContact}</td>
          </tr>
        `;
      });

      body += `</tbody></table>`;
    });

    if (hasData) {
      body += `
        <div class="summary-box" style="margin-top: 20px;">
          🎓 <strong>Total general de miembros matriculados:</strong> ${allUniqueStudentIds.size} &nbsp;|&nbsp; <strong>Total de asignaciones:</strong> ${relevantEnrollments.length}
        </div>
      `;
    } else {
      body += `<p style="text-align: center; color: #666; margin-top: 20px;">No hay matrículas registradas para los filtros seleccionados.</p>`;
    }

    const courseObj = courses.find((c) => String(c.id) === String(courseFilter));
    const subtitle = courseObj ? `Curso: ${courseObj.title}` : "Todos los Cursos";

    void openPrintWindow(
      "Reporte de Matrículas",
      subtitle,
      body
    ).catch(() => alert("No se pudo abrir la impresión."));
  };

  if (loading) {
    return (
      <div className="inscripciones-page">
        <Skeleton width="220px" height="2rem" />
        <Skeleton width="340px" height="1.1rem" style={{ marginTop: "8px", marginBottom: "1.5rem" }} />
        <div className="inscripciones-stats-grid desktop-statistics">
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

  return (
    <div className="inscripciones-page">
      <div className="inscripciones-header">
        <div className="inscripciones-header-info">
          <h1>
            <IoClipboardOutline /> Matrículas
          </h1>
          <p>Gestión académica y asignación de miembros a cursos activos del instituto</p>
        </div>

        <div className="inscripciones-header-actions">
          {role === "admin" && (
            <button
              type="button"
              className="btn secondary mobile-header-action"
              aria-label="Cursos"
              onClick={() => setShowCursosModal(true)}
            >
              <TbList aria-hidden="true" /> <span>Cursos</span>
            </button>
          )}

          <button
            type="button"
            className="btn primary mobile-header-action mobile-print" aria-label="Imprimir"
            onClick={handlePrintEnrollmentsReport}
          >
            <IoPrintOutline aria-hidden="true" /> <span>Imprimir</span>
          </button>
          {role === "admin" && (
            <button type="button" className="btn primary mobile-add" aria-label="Agregar inscripción"
              onClick={() => setFormOpen(true)}>
              <IoAddOutline className="mobile-only-action-icon" aria-hidden="true" /> <span>Agregar</span>
            </button>
          )}
        </div>
      </div>

      <div className="inscripciones-stats-grid desktop-statistics">
        <div className="inscripcion-stat-card">
          <div className="inscripcion-stat-icon blue">
            <IoClipboardOutline />
          </div>
          <div className="inscripcion-stat-content">
            <h3>{stats.totalEnrollments}</h3>
            <p>Matrículas Activas</p>
          </div>
        </div>

        <div className="inscripcion-stat-card">
          <div className="inscripcion-stat-icon green">
            <IoPeopleOutline />
          </div>
          <div className="inscripcion-stat-content">
            <h3>{stats.uniqueStudents}</h3>
            <p>Alumnos Matriculados</p>
          </div>
        </div>

        <div className="inscripcion-stat-card">
          <div className="inscripcion-stat-icon orange">
            <TbBooks />
          </div>
          <div className="inscripcion-stat-content">
            <h3>{stats.activeCourses}</h3>
            <p>Cursos con Alumnos</p>
          </div>
        </div>

        <div className="inscripcion-stat-card">
          <div className="inscripcion-stat-icon purple">
            <IoSchoolOutline />
          </div>
          <div className="inscripcion-stat-content">
            <h3>{stats.totalCourses}</h3>
            <p>Cursos Disponibles</p>
          </div>
        </div>
      </div>

      {role === "admin" && (
        <>
          {formOpen && <FormModal title={form.id ? "Editar inscripción" : "Agregar inscripción"} onClose={() => { resetForm(); setFormOpen(false); }}>
            <form onSubmit={handleSubmit}>
              <div className="inscripcion-form-grid">
                <div className="form-group">
                  <label>Estudiante / Miembro:</label>
                  <select
                    value={form.student_id}
                    onChange={(e) => setForm({ ...form, student_id: e.target.value })}
                    required
                  >
                    <option value="">-- Seleccionar Miembro --</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Curso a Asignar:</label>
                  <select
                    value={form.course_id}
                    onChange={(e) => setForm({ ...form, course_id: e.target.value })}
                    required
                  >
                    <option value="">-- Seleccionar Curso --</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="inscripcion-form-actions">
                  <button type="submit" className="btn primary">
                    {form.id ? "Actualizar" : "Matricular"}
                  </button>
                  {(form.id || form.student_id || form.course_id) && !form.id && (
                    <button
                      type="button"
                      onClick={resetForm}
                      className="btn cancel-btn"
                      title="Limpiar formulario"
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

      <div className="inscripciones-toolbar">
        <div className="inscripciones-search-container">
          <IoSearchOutline style={{ color: "var(--text-muted)", fontSize: "1.1rem" }} />
          <input
            type="text"
            placeholder="Buscar por estudiante, correo o curso..."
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

        <div className="inscripciones-filters">
          {role === "admin" && (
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

          <select
            value={courseFilter}
            onChange={(e) => {
              setCourseFilter(e.target.value);
              setCurrentPage(1);
            }}
          >
            <option value="">Todos los cursos ({courses.length})</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="table-container" tabIndex={0} role="region" aria-label="Tabla de matrículas">
        <table aria-label="Matrículas de estudiantes">
          <thead>
            <tr>
              <th scope="col" onClick={() => handleSort("student_name")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleSort("student_name"); } }} aria-sort={sortConfig?.key === "student_name" ? (sortConfig.direction === "asc" ? "ascending" : "descending") : "none"}>
                Miembro
                <span className="sort-icon">
                  {sortConfig?.key === "student_name" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                </span>
              </th>
              <th scope="col" onClick={() => handleSort("course_title")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleSort("course_title"); } }} aria-sort={sortConfig?.key === "course_title" ? (sortConfig.direction === "asc" ? "ascending" : "descending") : "none"}>
                Registrados
                <span className="sort-icon">
                  {sortConfig?.key === "course_title" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                </span>
              </th>
              <th scope="col">Última matrícula</th>
              <th scope="col" style={{ width: "5rem", textAlign: "center" }}>Acciones</th>
            </tr>
          </thead>

          <tbody>
            {paginatedEnrollments.length > 0 ? (
              paginatedEnrollments.map((group) => {
                const allStudentEnrollments = enrollments.filter((enrollment) => Number(enrollment.student_id) === group.studentId);
                const latestEnrollment = allStudentEnrollments.reduce((latest: any, enrollment: any) =>
                  !latest || String(enrollment.enrollment_date || "") > String(latest.enrollment_date || "") ? enrollment : latest, null);
                return <tr key={group.studentId}>
                  <td><span className="record-person-name">{group.studentName}</span></td>
                  <td><span className="enrollment-student-course-count">{allStudentEnrollments.length} {allStudentEnrollments.length === 1 ? "curso" : "cursos"}</span></td>
                  <td>{formatDate(latestEnrollment?.enrollment_date)}</td>
                  <td style={{ textAlign: "center" }}>
                    <RecordActions>
                      <ViewRecordButton label={`Ver matrículas de ${group.studentName}`} onClick={() => openStudentModal(group.studentId, "view")} />
                      {role === "admin" && <>
                        <button className="btn secondary btn-icon" onClick={() => openStudentModal(group.studentId, "edit")} aria-label="Editar Matrícula" title="Editar Matrícula"><IoCreateOutline /></button>
                        <button className="btn secondary btn-icon danger-outline" onClick={() => openStudentModal(group.studentId, "delete")} aria-label="Eliminar Matrícula" title="Eliminar Matrícula"><IoTrashOutline /></button>
                      </>}
                    </RecordActions>
                  </td>
                </tr>;
              })
            ) : (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", padding: "2.5rem 1rem", color: "var(--text-muted)" }}>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.5rem" }}>
                    <TbCertificate style={{ fontSize: "2rem", opacity: 0.5 }} />
                    <p style={{ margin: 0, fontSize: "0.95rem" }}>No se encontraron matrículas con los criterios especificados.</p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Pagination currentPage={currentPage} totalPages={totalPages} onChange={setCurrentPage} />

      {selectedStudentId != null && <FormModal
        title={studentModalMode === "edit" ? `Editar matrícula · ${selectedStudent?.name || "estudiante"}` : studentModalMode === "delete" ? `Eliminar matrícula · ${selectedStudent?.name || "estudiante"}` : `Matrículas de ${selectedStudent?.name || "estudiante"}`}
        onClose={() => { setSelectedStudentId(null); setStudentModalMode("view"); }}
      >
        <div className="enrollment-student-summary">
          {selectedStudent?.grade && <div><span>Organización</span><strong>{selectedStudent.grade}</strong></div>}
          {selectedStudent?.email && <div><span>Correo</span><strong>{selectedStudent.email}</strong></div>}
          {selectedStudent?.telefono && <div><span>Teléfono</span><strong>{selectedStudent.telefono}</strong></div>}
          <div><span>Cursos matriculados</span><strong>{allCoursesForSelectedStudent.length}</strong></div>
        </div>
        {allCoursesForSelectedStudent.length ? <div className="table-container enrollment-details-table">
          <table aria-label={`Cursos de ${selectedStudent?.name || "estudiante"}`}>
            <thead><tr><th>Curso</th><th>Maestro</th><th>Fecha de matrícula</th>{role === "admin" && studentModalMode !== "view" && <th>Acciones</th>}</tr></thead>
            <tbody>
              {allCoursesForSelectedStudent.map((enrollment) => {
                const course = courses.find((item) => Number(item.id) === Number(enrollment.course_id));
                return <tr key={enrollment.id}>
                  <td><strong>{course?.title || enrollment.course_title || "Curso no disponible"}</strong>{course?.description && <small className="enrollment-course-description">{course.description}</small>}</td>
                  <td>{course?.teacher_name || "Sin maestro asignado"}</td>
                  <td>{formatDate(enrollment.enrollment_date)}</td>
                  {role === "admin" && studentModalMode !== "view" && <td>
                    {studentModalMode === "edit"
                      ? <button className="btn secondary" onClick={() => { setSelectedStudentId(null); setStudentModalMode("view"); handleEdit(enrollment); }}>Editar</button>
                      : <button className="btn danger" onClick={() => void handleDelete(enrollment.id)}>Eliminar</button>}
                  </td>}
                </tr>;
              })}
            </tbody>
          </table>
        </div> : <p>Este estudiante no tiene matrículas activas.</p>}
      </FormModal>}

      {showCursosModal && !selectedCurso && (
        <FormModal title="Catálogo de cursos" onClose={() => setShowCursosModal(false)}>
          <div className="course-modal-body">
            <form onSubmit={handleAddCurso} style={{ display: "flex", gap: "0.5rem", marginBottom: "1.25rem" }}>
              <input
                type="text"
                placeholder={editingCursoId !== null ? "Editar nombre del curso..." : "Nombre del nuevo curso..."}
                value={cursoTitle}
                onChange={(e) => setCursoTitle(e.target.value)}
                style={{ flex: 1 }}
                required
              />
              <button type="submit" className={`btn primary ${editingCursoId === null ? "mobile-inline-add" : ""}`} aria-label={editingCursoId === null ? "Agregar curso" : "Guardar curso"}>
                {editingCursoId !== null ? "Guardar" : <><IoAddOutline aria-hidden="true" /> <span>Agregar</span></>}
              </button>
              {editingCursoId !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCursoId(null);
                    setCursoTitle("");
                    setCursoError(null);
                  }}
                  className="btn cancel-btn"
                  title="Cancelar"
                >
                  ✕
                </button>
              )}
            </form>

            {cursoError && <div className="error-message" style={{ marginBottom: "0.75rem" }}>{cursoError}</div>}

            <div style={{ maxHeight: "45vh", overflowY: "auto", paddingRight: "4px" }}>
              {courses.length > 0 ? (
                courses.map((c) => (
                  <div key={c.id} className="course-item-row">
                    <div className="course-item-info">
                      <button
                        type="button"
                        className="course-item-title"
                        onClick={() => handleOpenTopics(c)}
                        title={`Ver y administrar temas de ${c.title}`}
                      >
                        {c.title}
                      </button>
                      <span className="course-item-meta">
                        {c.teacher_name ? `Maestro: ${c.teacher_name}` : "Sin maestro asignado"}
                      </span>
                    </div>

                    <div style={{ display: "flex", gap: "0.4rem" }}>
                      <button
                        type="button"
                        className="btn secondary btn-icon"
                        onClick={() => handleEditCurso(c)}
                        aria-label="Editar Curso"
                        title="Editar nombre"
                      >
                        <IoCreateOutline />
                      </button>
                      <button
                        type="button"
                        className="btn secondary btn-icon danger-outline"
                        onClick={() => handleDeleteCurso(c.id)}
                        aria-label="Eliminar Curso"
                        title="Eliminar curso"
                      >
                        <IoTrashOutline />
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <p style={{ textAlign: "center", color: "var(--text-muted)", padding: "1.5rem" }}>
                  No hay cursos registrados en el sistema.
                </p>
              )}
            </div>
          </div>
        </FormModal>
      )}

      {selectedCurso && (
        <FormModal title={`Temas de ${selectedCurso.title}`} onClose={handleCloseTopics}>
          <div className="course-modal-body">
            <p style={{ color: "var(--text-muted)", fontSize: "0.88rem", margin: "0 0 1rem 0" }}>
              Organiza y registra los capítulos o unidades que se dictarán a los alumnos en este curso.
            </p>

            <form onSubmit={handleTopicSubmit} style={{ display: "flex", gap: "0.5rem", marginBottom: "1.25rem" }}>
              <input
                type="text"
                placeholder={editingTopicId !== null ? "Editar tema o capítulo..." : "Nuevo tema o capítulo..."}
                value={topicForm.title}
                onChange={(e) => setTopicForm((prev) => ({ ...prev, title: e.target.value }))}
                style={{ flex: 1 }}
                required
              />
              <button type="submit" className={`btn primary ${editingTopicId === null ? "mobile-inline-add" : ""}`} aria-label={editingTopicId === null ? "Agregar tema" : "Guardar tema"}>
                {editingTopicId !== null ? "Guardar" : <><IoAddOutline aria-hidden="true" /> <span>Agregar</span></>}
              </button>
              {editingTopicId !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingTopicId(null);
                    setTopicForm({ title: "", description: "", order_index: "" });
                    setTopicError(null);
                  }}
                  className="btn cancel-btn"
                  title="Cancelar"
                >
                  ✕
                </button>
              )}
            </form>

            {topicError && <div className="error-message" style={{ marginBottom: "0.75rem" }}>{topicError}</div>}

            {loadingTopics ? (
              <p style={{ textAlign: "center", color: "var(--text-muted)", padding: "1.5rem" }}>Cargando temas...</p>
            ) : topics.length > 0 ? (
              <div className="table-container" style={{ maxHeight: "40vh", overflowY: "auto" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Tema / Capítulo</th>
                      <th style={{ width: "100px", textAlign: "center" }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topicPage.items.map((t) => (
                      <tr key={t.id}>
                        <td><strong>{t.title}</strong></td>
                        <td style={{ textAlign: "center" }}>
                          <RecordActions>
                            <button
                              type="button"
                              className="btn secondary btn-icon"
                              onClick={() => handleEditTopic(t)}
                              aria-label="Editar Tema"
                              title="Editar"
                            >
                              <IoCreateOutline />
                            </button>
                            <button
                              type="button"
                              className="btn secondary btn-icon danger-outline"
                              onClick={() => handleDeleteTopic(t.id)}
                              aria-label="Eliminar Tema"
                              title="Eliminar"
                            >
                              <IoTrashOutline />
                            </button>
                          </RecordActions>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pagination currentPage={topicPage.currentPage} totalPages={topicPage.totalPages} onChange={topicPage.setPage} />
              </div>
            ) : (
              <p style={{ textAlign: "center", color: "var(--text-muted)", padding: "1.5rem" }}>
                No hay temas registrados para este curso todavía.
              </p>
            )}
          </div>
        </FormModal>
      )}
    </div>
  );
}

