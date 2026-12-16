import RecordActions from "../components/RecordActions";
import { TABLE_PAGE_SIZE } from "../shared/constants";
import Pagination from "../components/Pagination";
import { ViewRecordButton } from "../components/RecordDetails";
import { canAccessModule, canManageModule, readSessionUser } from "../utils/access";
import { TbCoin } from "react-icons/tb";
import { isAndroidApp } from "../utils/androidReports";
import FormModal from "../components/FormModal";
import { confirmAppAction } from "../components/AppDialogHost";
import { usePagedList } from "../hooks/usePagedList";
import { useReservationOptions } from "../hooks/useReservationOptions";
import { businessDate } from "../utils/utilidadesFecha";
import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { IoCreateOutline, IoTrashOutline, IoPrintOutline, IoCashOutline } from "react-icons/io5";
import { FiMapPin, FiSearch } from "react-icons/fi";
import { FaMoneyBillWave, FaCheckCircle, FaPlus } from "react-icons/fa";
import { TbAlertTriangle } from "react-icons/tb";
import { formatCalendarDate } from "../utils/utilidadesFecha";
import { Skeleton } from "../components/Esqueleto";
import { openPrintWindow } from "../utils/utilidadesReportes";
import ReportFilterModal from "../components/ReportFilterModal";
import api from "../api";
import useAvailableTrips from "../hooks/usarViajesDisponibles";

const getTodayYMD = businessDate;

const capitalizarMedio = (value: string = "efectivo") => {
  return value.charAt(0).toUpperCase() + value.slice(1);
};

export default function PagosTemplos() {
  const canManage = canManageModule(readSessionUser(), "pagos-templos");
  const navigate = useNavigate();

  const [selectedPaymentGroup, setSelectedPaymentGroup] = useState<any | null>(null);
  const [groupPayments, setGroupPayments] = useState<any[]>([]);
  const [groupPaymentsLoading, setGroupPaymentsLoading] = useState(false);
  const [groupPaymentsError, setGroupPaymentsError] = useState("");
  const [groupPaymentsMode, setGroupPaymentsMode] = useState<"view" | "edit" | "delete">("view");
  const [groupPaymentsRevision, setGroupPaymentsRevision] = useState(0);
  const [role, setRole] = useState<string>("");
  const [trips, setTrips] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [optionsRevision, setOptionsRevision] = useState(0);
  const [loading, setLoading] = useState(true);

  const [filterTripId, setFilterTripId] = useState("");
  const [filterUserId, setFilterUserId] = useState("");
  const [filterPaymentType, setFilterPaymentType] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [currentPage, setCurrentPage] = useState(1);
  const recordsPerPage = TABLE_PAGE_SIZE;

  const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [editingPayment, setEditingPayment] = useState<any | null>(null);
  const [isDeletingId, setIsDeletingId] = useState<number | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    trip_id: "",
    attendance_id: "",
    payment_amount: "",
    payment_date: getTodayYMD(),
    payment_type: "efectivo",
  });

  const listParams = { page: currentPage, limit: recordsPerPage, trip_id: filterTripId || undefined, member_id: filterUserId || undefined, payment_type: filterPaymentType || undefined, search: searchQuery || undefined, sort: sortConfig?.key, direction: sortConfig?.direction };
  const page = usePagedList<any>("/temple-amortizations/grouped", listParams, canAccessModule(readSessionUser(), "pagos-templos", false));
  const pagos = page.items;
  const hasUpcomingProgrammedTrip = useMemo(() => {
    const today = businessDate();
    return trips.some(trip => String(trip.status || "").toLowerCase() === "programado"
      && String(trip.date || "").slice(0, 10) >= today
      && !trip.archived_at);
  }, [trips]);
  const options = useReservationOptions([paymentForm.trip_id], optionsRevision);
  const reservations = options.items;

  useEffect(() => {
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    setRole(user.role || "");
    if (!canAccessModule(user, "pagos-templos", false)) {
      navigate("/", { replace: true });
      return;
    }
  }, [navigate]);

  const fetchTrips = async () => {
    const { data } = await api.get("/temple-trips");
    setTrips(data);
  };

  const fetchUsers = async () => {
    const { data } = await api.get(readSessionUser()?.role !== "admin" ? "/users/travel-members" : "/users");
    setUsers(data);
  };

  const fetchReservations = () => setOptionsRevision(value => value + 1);
  const fetchPagos = () => page.refresh();
  useEffect(() => {
    if (!canAccessModule(readSessionUser(), "pagos-templos", false)) return;
    Promise.all([fetchTrips(), fetchUsers()]).catch(() => setPaymentError("Error al cargar los catálogos"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedPaymentGroup?.user_id || !selectedPaymentGroup?.trip_id) return;
    const controller = new AbortController();
    setGroupPayments([]);
    setGroupPaymentsError("");
    setGroupPaymentsLoading(true);
    api.get<any[]>(`/temple-amortizations/member/${selectedPaymentGroup.user_id}/trip/${selectedPaymentGroup.trip_id}/records`, { signal: controller.signal })
      .then(({ data }) => setGroupPayments(data))
      .catch(() => { if (!controller.signal.aborted) setGroupPaymentsError("No se pudieron cargar los pagos de este viaje."); })
      .finally(() => { if (!controller.signal.aborted) setGroupPaymentsLoading(false); });
    return () => controller.abort();
  }, [selectedPaymentGroup?.user_id, selectedPaymentGroup?.trip_id, groupPaymentsRevision]);

  const openGroupPayments = (group: any, mode: "view" | "edit" | "delete" = "view") => {
    setGroupPaymentsMode(mode);
    setSelectedPaymentGroup(group);
  };
  const closeGroupPayments = () => {
    setSelectedPaymentGroup(null);
    setGroupPayments([]);
    setGroupPaymentsMode("view");
  };

  const availableReservationsForSelectedTrip = useMemo(() => {
    if (!paymentForm.trip_id) return [];
    return reservations
      .filter(r => r.trip_id === Number(paymentForm.trip_id) && Number(r.pending_payment) > 0)
      .sort((a, b) => (a.user_name || "").localeCompare(b.user_name || ""));
  }, [paymentForm.trip_id, reservations]);

  const selectedReservationForPayment = reservations.find(
    r => r.id === Number(paymentForm.attendance_id)
  );

  const availableTrips = useAvailableTrips(trips);

  const handleOpenPaymentModal = () => {
    setEditingPayment(null);
    setPaymentError("");
    setPaymentForm({ trip_id: "", attendance_id: "", payment_amount: "", payment_date: getTodayYMD(), payment_type: "efectivo" });
    setShowPaymentModal(true);
  };

  const handleOpenEditModal = (pago: any) => {
    setEditingPayment(pago);
    setPaymentError("");
    setPaymentForm({
      trip_id: "",
      attendance_id: "",
      payment_amount: String(pago.payment_amount),
      payment_date: pago.payment_date ? pago.payment_date.split("T")[0] : getTodayYMD(),
      payment_type: pago.payment_type || "efectivo",
    });
    setShowPaymentModal(true);
  };

  const handleClosePaymentModal = () => {
    setShowPaymentModal(false);
    setPaymentError("");
    setEditingPayment(null);
  };

  const handleDeletePayment = async (pago: any) => {
    if (!await confirmAppAction(`¿Eliminar el pago de $${Number(pago.payment_amount).toLocaleString()} de ${pago.miembro_nombre}?`)) return;
    setIsDeletingId(pago.id);
    try {
      await api.delete(`/temple-amortizations/${pago.id}`);
      setGroupPayments((current) => current.filter((payment) => Number(payment.id) !== Number(pago.id)));
      await fetchReservations();
      await fetchPagos();
      setGroupPaymentsRevision((revision) => revision + 1);
    } catch (err: any) {
      alert(err.response?.data?.message || "Error al eliminar el pago");
    } finally {
      setIsDeletingId(null);
    }
  };

  const handlePaymentChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setPaymentForm(prev => ({ ...prev, [name]: value, ...(name === "trip_id" ? { attendance_id: "" } : {}) }));
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentError("");
    const amount = Number(paymentForm.payment_amount);
    if (Number.isNaN(amount) || amount <= 0) {
      setPaymentError("Ingresa un monto válido mayor a cero");
      return;
    }
    setIsSubmittingPayment(true);
    try {
      if (editingPayment) {
        await api.put(`/temple-amortizations/${editingPayment.id}`, {
          payment_amount: amount,
          payment_date: paymentForm.payment_date,
          payment_type: paymentForm.payment_type,
        });
      } else {
        await api.post("/temple-amortizations", {
          attendance_id: Number(paymentForm.attendance_id),
          payment_amount: amount,
          payment_date: paymentForm.payment_date,
          payment_type: paymentForm.payment_type,
        });
      }
      handleClosePaymentModal();
      await fetchReservations();
      await fetchPagos();
    } catch (err: any) {
      setPaymentError(err.response?.data?.message || (editingPayment ? "Error al editar el pago" : "Error al registrar el pago"));
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  const handleSort = (key: string) => {
    setCurrentPage(1);
    setSortConfig(prev =>
      prev?.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "asc" }
    );
  };

  const filteredTotals = { totalPagado: Number(page.summary.totalPagado || 0), totalAdeudado: Number(page.summary.totalAdeudado || 0) };
  const totalSaldados = Number(page.summary.totalSaldados || 0);

  const handlePrintReport = async (selectedTripId: string) => {
    const printWindow = isAndroidApp() ? null : window.open("", "_blank"); if (!printWindow && !isAndroidApp()) return;
    try {
      const { data: report } = await api.get("/temple-amortizations/report", {
        params: {
          trip_id: selectedTripId || undefined,
          member_id: filterUserId || undefined,
          payment_type: filterPaymentType || undefined,
          search: searchQuery || undefined,
        }
      });
      const filteredPagos: any[] = report.items;
      const filteredTotals = { totalPagado: Number(report.summary.totalPagado || 0), totalAdeudado: Number(report.summary.totalAdeudado || 0) };
      const totalPagadoEfectivo = filteredPagos.reduce((acc, p) => acc + (p.payment_type === "efectivo" ? Number(p.payment_amount) : 0), 0);
      const totalPagadoTransferencia = filteredPagos.reduce((acc, p) => acc + (p.payment_type === "transferencia" ? Number(p.payment_amount) : 0), 0);
      const totalPagadoDonacion = filteredPagos.reduce((acc, p) => acc + (p.payment_type === "donacion" ? Number(p.payment_amount) : 0), 0);

      let body = `<table><thead><tr><th>Miembro</th><th>Pagado</th><th>Pendiente</th><th>Fecha Pago</th><th>Medio Pago</th></tr></thead><tbody>`;
      filteredPagos.forEach(p => {
        body += `<tr><td>${p.miembro_nombre}</td><td>$${Number(p.payment_amount).toLocaleString()}</td><td>$${Number(p.monto_adeudado).toLocaleString()}</td><td>${formatCalendarDate(p.payment_date)}</td><td>${capitalizarMedio(p.payment_type)}</td></tr>`;
      });
      body += `</tbody></table>`;

      body += `<div style="margin-top:24px;padding:16px 20px;background:#f8f9fa;border:1px solid #dee2e6;border-radius:8px;display:flex;gap:2rem;">
        <div><span style="font-size:12px;text-transform:uppercase;color:#888;letter-spacing:0.5px;">Total Pagado</span><br><strong style="font-size:18px;">$${filteredTotals.totalPagado.toLocaleString()}</strong></div>
        <div><span style="font-size:12px;text-transform:uppercase;color:#888;letter-spacing:0.5px;">Total Adeudado</span><br><strong style="font-size:18px;">$${filteredTotals.totalAdeudado.toLocaleString()}</strong></div>
        <div><span style="font-size:12px;text-transform:uppercase;color:#888;letter-spacing:0.5px;">Efectivo</span><br><strong style="font-size:18px;">$${totalPagadoEfectivo.toLocaleString()}</strong></div>
        <div><span style="font-size:12px;text-transform:uppercase;color:#888;letter-spacing:0.5px;">Transferencia</span><br><strong style="font-size:18px;">$${totalPagadoTransferencia.toLocaleString()}</strong></div>
        <div><span style="font-size:12px;text-transform:uppercase;color:#888;letter-spacing:0.5px;">Donación</span><br><strong style="font-size:18px;">$${totalPagadoDonacion.toLocaleString()}</strong></div>
    </div>`;

      const selectedTrip = trips.find(trip => String(trip.id) === selectedTripId);
      const subtitle = selectedTrip ? `Viaje: ${formatCalendarDate(selectedTrip.date)}${selectedTrip.temple_name ? ` · ${selectedTrip.temple_name}` : ""}` : "Todos los viajes";
      await openPrintWindow("Reporte de Pagos al Templo", subtitle, body, printWindow);
    } catch { printWindow?.close(); setPaymentError("No se pudo generar el reporte"); }
  };

  const totalPages = Math.max(1, Math.ceil(page.total / recordsPerPage));
  const currentRecords = page.items;
  useEffect(() => { if (currentPage > totalPages) setCurrentPage(totalPages); }, [totalPages, currentPage]);

  if (loading || (!page.loaded && page.loading)) {
    return (
      <div>
        <Skeleton width="240px" height="1.8rem" />
        <Skeleton width="200px" height="1.1rem" style={{ marginTop: "8px" }} />
        <div style={{ display: "flex", gap: "10px", marginTop: "1rem" }}>
          <Skeleton height="2.5rem" style={{ flex: 1 }} />
          <Skeleton height="2.5rem" style={{ flex: 1 }} />
          <Skeleton height="2.5rem" width="100px" />
        </div>
        <div style={{ marginTop: "1rem" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} style={{ display: "flex", gap: "1rem" }}>
                <Skeleton height="1rem" style={{ flex: 2 }} />
                <Skeleton height="1rem" style={{ flex: 1 }} />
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
    <div className="asistencia-page">
      {(page.error || options.error || paymentError) && <p role="alert">{page.error || options.error || paymentError}</p>}
      {page.loading && page.loaded && <p role="status">Actualizando resultados...</p>}
      <div className="asistencia-header">
        <div className="asistencia-header-info">
          <h1><span className="page-title-icon"><FiMapPin /></span> Historial de Pagos</h1>
          <p>Historial de amortizaciones de los viajes al templo</p>
        </div>
        <div className="asistencia-header-actions">
          {canManage && <button type="button" className="btn primary mobile-header-action mobile-pay" aria-label="Registrar pago" onClick={handleOpenPaymentModal}><FaPlus className="desktop-action-icon" aria-hidden="true" /><TbCoin className="mobile-only-action-icon" aria-hidden="true" /> <span>Agregar</span></button>}
          <button type="button" onClick={() => setShowReportModal(true)} className="btn secondary mobile-header-action mobile-print" aria-label="Imprimir"><IoPrintOutline aria-hidden="true" /> <span>Imprimir</span></button>
        </div>
      </div>

      <div className="asistencia-stats-grid desktop-statistics">
        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon blue"><IoCashOutline /></div>
          <div className="asistencia-stat-content">
            <h3>{page.loading ? "…" : page.total}</h3>
            <p>Miembros / viajes</p>
          </div>
        </div>
        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon green"><FaMoneyBillWave /></div>
          <div className="asistencia-stat-content">
            <h3>{page.loading ? "…" : `$${filteredTotals.totalPagado.toLocaleString()}`}</h3>
            <p>Total Pagado</p>
          </div>
        </div>
        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon orange"><TbAlertTriangle /></div>
          <div className="asistencia-stat-content">
            <h3>{page.loading ? "…" : `$${filteredTotals.totalAdeudado.toLocaleString()}`}</h3>
            <p>Deuda de reservas</p>
          </div>
        </div>
        <div className="asistencia-stat-card">
          <div className="asistencia-stat-icon purple"><FaCheckCircle /></div>
          <div className="asistencia-stat-content">
            <h3>{page.loading ? "…" : totalSaldados}</h3>
            <p>Reservas saldadas</p>
          </div>
        </div>
      </div>

      <div className="asistencia-toolbar">
        <div className="asistencia-search-container">
          <FiSearch style={{ color: "var(--text-muted)", flexShrink: 0 }} />
          <input
            type="text"
            placeholder="Buscar por miembro..."
            value={searchQuery}
            onChange={e => { setSearchQuery(e.target.value); setCurrentPage(1); }}
          />
          {searchQuery && (
            <button className="search-clear-btn" onClick={() => setSearchQuery("")} title="Limpiar" aria-label="Limpiar búsqueda">✕</button>
          )}
        </div>
        <div className="asistencia-filters">
          <select
            value={filterTripId}
            onChange={e => { setFilterTripId(e.target.value); setCurrentPage(1); }}
          >
            <option value="">Viajes</option>
            {trips.map(t => (
              <option key={t.id} value={t.id}>
                {formatCalendarDate(t.date)}
              </option>
            ))}
          </select>

          <select
            value={filterUserId}
            onChange={e => { setFilterUserId(e.target.value); setCurrentPage(1); }}
          >
            <option value="">Miembros</option>
            {users.map(u => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>

          <select
            value={filterPaymentType}
            onChange={e => { setFilterPaymentType(e.target.value); setCurrentPage(1); }}
          >
            <option value="">Medios de pago</option>
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
            <option value="donacion">Donación</option>
            <option value="adelanto">Adelanto inicial</option>
          </select>
        </div>
      </div>

      {showPaymentModal && (
        <FormModal title={editingPayment ? `Editar pago de ${editingPayment.miembro_nombre}` : "Agregar pago"} onClose={handleClosePaymentModal} busy={isSubmittingPayment}>
          <form onSubmit={handlePaymentSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>

            {!editingPayment && (
              <>
                <div className="form-group">
                  <label htmlFor="pay_trip_id">Viaje</label>
                  <select
                    id="pay_trip_id"
                    name="trip_id"
                    value={paymentForm.trip_id}
                    onChange={handlePaymentChange}
                    required
                  >
                    <option value="">Elegir viaje</option>
                    {availableTrips.map(t => (
                      <option key={t.id} value={t.id}>{formatCalendarDate(t.date)}</option>
                    ))}
                  </select>
                </div>

                {paymentForm.trip_id && (
                  <div className="form-group">
                    <label htmlFor="pay_attendance_id">Miembro</label>
                    <select
                      id="pay_attendance_id"
                      name="attendance_id"
                      value={paymentForm.attendance_id}
                      onChange={handlePaymentChange}
                      required
                    >
                      <option value="">Elegir miembro</option>
                      {availableReservationsForSelectedTrip.map(res => (
                        <option key={res.id} value={res.id}>{res.user_name}</option>
                      ))}
                    </select>
                    {availableReservationsForSelectedTrip.length === 0 && (
                      <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", margin: "4px 0 0" }}>
                        Sin saldo pendiente para este viaje.
                      </p>
                    )}
                  </div>
                )}

                {selectedReservationForPayment && (
                  <div className="payment-info-card">
                    <p><strong>{selectedReservationForPayment.user_name}</strong></p>
                    <div className="payment-info-grid">
                      <span>Pagado: <strong>${Number(selectedReservationForPayment.advance_payment).toLocaleString()}</strong></span>
                      <span>Saldo: <strong>${Number(selectedReservationForPayment.pending_payment).toLocaleString()}</strong></span>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="form-group">
              <label htmlFor="pay_payment_amount">Monto de Pago</label>
              <input
                id="pay_payment_amount"
                name="payment_amount"
                type="number"
                min="0.01"
                step="0.01"
                value={paymentForm.payment_amount}
                onChange={handlePaymentChange}
                placeholder="Ingrese el monto a pagar"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="pay_payment_date">Fecha de Pago</label>
              <input
                id="pay_payment_date"
                name="payment_date"
                type="date"
                value={paymentForm.payment_date}
                readOnly
                style={{ background: "var(--bg-body, #f5f5f5)", cursor: "not-allowed", opacity: 0.8 }}
              />
              <div style={{ display: "flex", gap: "1rem", alignItems: "center" }}>
                <label style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>Medio Pago</label>
                <select
                  style={{ flex: 1, minWidth: "120px" }}
                  value={paymentForm.payment_type || "efectivo"}
                  onChange={(e) => setPaymentForm(prev => ({ ...prev, payment_type: e.target.value }))}
                >
                  <option value="efectivo">Efectivo</option>
                  <option value="transferencia">Transferencia</option>
                  <option value="donacion">Donación</option>
                </select>
              </div>
            </div>

            {paymentError && (
              <p style={{ color: "var(--danger)", margin: 0 }}>{paymentError}</p>
            )}

            <div className="form-group full-width" style={{ marginTop: "0.5rem" }}>
              <button
                type="submit"
                className="btn primary"
                disabled={isSubmittingPayment || (!editingPayment && !selectedReservationForPayment)}
              >
                {isSubmittingPayment
                  ? (editingPayment ? "Guardando..." : "Pagando...")
                  : (editingPayment ? "Guardar" : "Pagar")}
              </button>
              <button type="button" onClick={handleClosePaymentModal} className="btn cancel-btn">
                Cancelar
              </button>
            </div>
          </form>
        </FormModal>
      )}

      <div className="table-container">
        {pagos.length === 0 ? (
          <p style={{ textAlign: "center", color: "var(--text-muted)", padding: "2rem 0" }}>
            {filterTripId
              ? "No hay pagos registrados para el viaje seleccionado."
              : filterUserId || filterPaymentType || searchQuery
                ? "No hay pagos que coincidan con los filtros seleccionados."
                : hasUpcomingProgrammedTrip
                  ? "No hay pagos registrados para los viajes programados."
                  : "No hay viajes programados."}
          </p>
        ) : (
          <div className="table-container" tabIndex={0} role="region" aria-label="Tabla de pagos de viajes al templo">
            <table aria-label="Pagos de viajes al templo">
              <thead>
                <tr>
                  <th scope="col" onClick={() => handleSort("miembro_nombre")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleSort("miembro_nombre"); } }} aria-sort={sortConfig?.key === "miembro_nombre" ? (sortConfig.direction === "asc" ? "ascending" : "descending") : "none"}>
                    Miembro
                    <span className="sort-icon">
                      {sortConfig?.key === "miembro_nombre" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                    </span>
                  </th>
                  <th scope="col" onClick={() => handleSort("payment_amount")} className="sortable-header" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleSort("payment_amount"); } }} aria-sort={sortConfig?.key === "payment_amount" ? (sortConfig.direction === "asc" ? "ascending" : "descending") : "none"}>
                    Monto Pagado
                    <span className="sort-icon">
                      {sortConfig?.key === "payment_amount" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                    </span>
                  </th>
                  <th scope="col" style={{ width: "96px", textAlign: "center" }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {currentRecords.map((group: any) => (
                  <tr key={`${group.user_id}-${group.trip_id}`}>
                    <td>
                      <div className="record-person-name">{group.miembro_nombre}</div>
                      <small className="payment-group-trip">{group.temple_name || "Viaje al templo"} · {formatCalendarDate(group.trip_date)}</small>
                    </td>
                    <td>${Number(group.payment_amount).toLocaleString()}</td>
                    <td>
                      <RecordActions>
                        <ViewRecordButton label={`Ver pagos de ${group.miembro_nombre}`} onClick={() => openGroupPayments(group, "view")} />
                        {canManage && <>
                          <button
                            className="btn secondary btn-icon"
                            onClick={() => openGroupPayments(group, "edit")}
                            aria-label="Editar"
                          >
                            <IoCreateOutline />
                          </button>
                          <button
                            className="btn secondary btn-icon danger-outline"
                            onClick={() => openGroupPayments(group, "delete")}
                            disabled={isDeletingId != null}
                            aria-label="Eliminar"
                          >
                            <IoTrashOutline />
                          </button>
                        </>}
                      </RecordActions>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Pagination currentPage={currentPage} totalPages={totalPages} onChange={setCurrentPage} />
      {showReportModal && <ReportFilterModal
        title="Imprimir pagos"
        description="Elige el viaje cuyos pagos quieres incluir en el informe."
        label="Viaje"
        allLabel="Todos los viajes"
        initialValue={filterTripId}
        options={trips.map(trip => ({ value: String(trip.id), label: `${formatCalendarDate(trip.date)}${trip.temple_name ? ` · ${trip.temple_name}` : ""}` }))}
        onClose={() => setShowReportModal(false)}
        onPrint={handlePrintReport}
      />}
      {selectedPaymentGroup && <FormModal title={`${groupPaymentsMode === "view" ? "Pagos de" : groupPaymentsMode === "edit" ? "Editar pago ·" : "Eliminar pago ·"} ${selectedPaymentGroup.miembro_nombre}`} onClose={closeGroupPayments}>
        <div className="payment-group-details">
          <p><strong>Viaje:</strong> {selectedPaymentGroup.temple_name || "Viaje al templo"} · {formatCalendarDate(selectedPaymentGroup.trip_date)}</p>
          <p><strong>Total pagado en este viaje:</strong> ${Number(selectedPaymentGroup.payment_amount).toLocaleString()}</p>
          <p><strong>Saldo del viaje:</strong> ${Number(selectedPaymentGroup.monto_adeudado).toLocaleString()}</p>
        </div>
        {groupPaymentsLoading && <p role="status">Cargando pagos…</p>}
        {groupPaymentsError && <p role="alert">{groupPaymentsError}</p>}
        {!groupPaymentsLoading && !groupPaymentsError && groupPayments.length > 0 && <div className="table-container payment-group-details-table">
          <table aria-label={`Pagos de ${selectedPaymentGroup.miembro_nombre} en este viaje`}>
            <thead><tr><th>Fecha</th><th>Monto</th><th>Medio de pago</th>{groupPaymentsMode !== "view" && canManage && <th>Acciones</th>}</tr></thead>
            <tbody>{groupPayments.map((payment: any) => <tr key={payment.id}>
              <td>{formatCalendarDate(payment.payment_date)}</td>
              <td>${Number(payment.payment_amount).toLocaleString()}</td>
              <td>{payment.is_advance ? "Adelanto inicial" : capitalizarMedio(payment.payment_type)}</td>
              {groupPaymentsMode !== "view" && canManage && <td>{payment.is_advance
                ? <span className="payment-advance-note">Se administra desde Reservar viajes</span>
                : <RecordActions>
                  {groupPaymentsMode === "edit"
                    ? <button type="button" className="btn secondary btn-icon" aria-label="Editar este pago" onClick={() => { closeGroupPayments(); handleOpenEditModal(payment); }}><IoCreateOutline aria-hidden="true" /></button>
                    : <button type="button" className="btn secondary btn-icon danger-outline" aria-label="Eliminar este pago" onClick={() => void handleDeletePayment(payment)} disabled={isDeletingId === payment.id}><IoTrashOutline aria-hidden="true" /></button>}
                </RecordActions>}
              </td>}
            </tr>)}</tbody>
          </table>
        </div>}
        {!groupPaymentsLoading && !groupPaymentsError && !groupPayments.length && <p>Este miembro no tiene pagos registrados para el viaje seleccionado.</p>}
      </FormModal>}
    </div>
  );
}
