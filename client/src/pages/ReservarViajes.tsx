import RecordActions from "../components/RecordActions";
import { TABLE_PAGE_SIZE } from "../shared/constants";
import Pagination from "../components/Pagination";
import { ViewRecordButton } from "../components/RecordDetails";
import { canAccessModule, canManageModule, readSessionUser } from "../utils/access";
import { TbCoin } from "react-icons/tb";
import { IoAddOutline } from "react-icons/io5";
import { isAndroidApp } from "../utils/androidReports";
import FormModal from "../components/FormModal";
import { showAppMessage } from "../components/AppDialogHost";
import { usePagedList } from "../hooks/usePagedList";
import { useReservationOptions } from "../hooks/useReservationOptions";
import { businessDate } from "../utils/utilidadesFecha";
import { useEffect, useState, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { FaPlus, FaMoneyBillWave, FaCalendarCheck } from "react-icons/fa";
import { IoCreateOutline, IoTrashOutline, IoCarOutline, IoPrintOutline } from "react-icons/io5";
import { FiMapPin, FiSearch } from "react-icons/fi";
import { TbAlertTriangle } from "react-icons/tb";
import { formatCalendarDate, toYMD } from "../utils/utilidadesFecha";
import { openPrintWindow } from "../utils/utilidadesReportes";
import ReportFilterModal from "../components/ReportFilterModal";
import { Skeleton } from "../components/Esqueleto";
import api from "../api";
import { Trip } from "../shared/types";
import useAvailableTrips from "../hooks/usarViajesDisponibles";
import type { BasicUser } from "../interfaces/Common";

const getTodayYMD = businessDate;

export default function TripReservations() {
    const canManage = canManageModule(readSessionUser(), "reservar-viajes");
    const navigate = useNavigate();
    const [selectedMember, setSelectedMember] = useState<any | null>(null);
    const [memberReservations, setMemberReservations] = useState<any[]>([]);
    const [memberReservationsLoading, setMemberReservationsLoading] = useState(false);
    const [memberReservationsError, setMemberReservationsError] = useState("");
    const [memberReservationsMode, setMemberReservationsMode] = useState<"view" | "edit" | "delete">("view");
    const [formOpen, setFormOpen] = useState(false);
    const [users, setUsers] = useState<BasicUser[]>([]);
    const [trips, setTrips] = useState<Trip[]>([]);
    const [optionsRevision, setOptionsRevision] = useState(0);
    const [listError, setListError] = useState("");
    const [editingId, setEditingId] = useState<number | null>(null);
    const [reservationToCancel, setReservationToCancel] = useState<any | null>(null);
    const [cancellationReason, setCancellationReason] = useState("");
    const [isCancellingReservation, setIsCancellingReservation] = useState(false);
    const [role, setRole] = useState<string | null>(null);
    const [showBatchPaymentModal, setShowBatchPaymentModal] = useState(false);
    const [batchTripId, setBatchTripId] = useState("");
    const [batchRows, setBatchRows] = useState<any[]>([]);
    const [batchLoading, setBatchLoading] = useState(false);
    const [batchSubmitting, setBatchSubmitting] = useState(false);
    const [batchError, setBatchError] = useState("");
    const [formData, setFormData] = useState({
        user_id: "",
        trip_id: "",
        register_date: getTodayYMD(),
        advance_payment: "",
        pending_payment: "",
        due_date: ""
    });

    const [showPaymentModal, setShowPaymentModal] = useState(false);
    const [paymentError, setPaymentError] = useState<string>("");
    const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
    const [paymentForm, setPaymentForm] = useState({
        trip_id: "",
        attendance_id: "",
        payment_amount: "",
        payment_date: getTodayYMD(),
        payment_type: "efectivo"
    });

    const [filterTripId, setFilterTripId] = useState<string>("");
    const [paymentStatusFilter, setPaymentStatusFilter] = useState<"" | "paid" | "balance">("");
    const [showReportModal, setShowReportModal] = useState(false);
    const [filterUserId, setFilterUserId] = useState<string>("");
    const [searchQuery, setSearchQuery] = useState("");
    const [currentPage, setCurrentPage] = useState(1);
    const recordsPerPage = TABLE_PAGE_SIZE;
    const [loading, setLoading] = useState(true);

    const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);

    const handleSort = (key: string) => {
        setCurrentPage(1);
        setSortConfig(prev =>
            prev?.key === key
                ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
                : { key, direction: "asc" }
        );
    };

    useEffect(() => {
        const user = JSON.parse(localStorage.getItem("user") || "{}");
        const userRole = user.role || "";
        setRole(userRole);

        if (!canAccessModule(user, "reservar-viajes", false)) {
            navigate("/", { replace: true });
            return;
        }
    }, [navigate]);

    const fetchUsers = async () => {
        const { data } = await api.get(readSessionUser()?.role !== "admin" ? "/users/travel-members" : "/users");
        setUsers(data);
    };

    const fetchTrips = async () => {
        const { data } = await api.get('/temple-trips');
        setTrips(data);
    };

    const listParams = {
        page: currentPage, limit: recordsPerPage, trip_id: filterTripId || undefined, payment_status: paymentStatusFilter || undefined,
        user_id: filterUserId || undefined, search: searchQuery || undefined, sort: sortConfig?.key, direction: sortConfig?.direction
    };
    const page = usePagedList<any>("/trip-reservations/grouped", listParams, canAccessModule(readSessionUser(), "reservar-viajes", false));
    const reservations = page.items, totalRecords = page.total;
    const reservationTotals = { totalPaid: Number(page.summary.totalPaid || 0), totalPending: Number(page.summary.totalPending || 0) };
    const fetchReservations = () => page.refresh();
    const options = useReservationOptions([formData.trip_id, paymentForm.trip_id], optionsRevision);
    const reservationOptions = options.items;
    const fetchOptions = () => { setOptionsRevision(value => value + 1); };
    const currentMonth = businessDate().slice(0, 7);
    const hasUpcomingProgrammedTrip = useMemo(() => {
        const today = businessDate();
        return trips.some((trip: any) => String(trip.status || "").toLowerCase() === "programado"
            && String(trip.date || "").slice(0, 10) >= today
            && !trip.archived_at);
    }, [trips]);
    const batchTrips = useMemo(() => trips.filter((trip: any) => {
        const tripMonth = String(trip.date || "").slice(0, 7);
        const status = String(trip.status || "").toLowerCase();
        return tripMonth === currentMonth && !["cancelado", "cancelada", "canceled", "cancelled"].includes(status);
    }).sort((a: any, b: any) => String(a.date).localeCompare(String(b.date))), [trips, currentMonth]);
    useEffect(() => {
        if (!canAccessModule(readSessionUser(), "reservar-viajes", false)) return;
        Promise.all([fetchUsers(), fetchTrips()]).catch(() => setListError("Error al cargar los catálogos")).finally(() => setLoading(false));
    }, []);

    useEffect(() => {
        if (!showBatchPaymentModal || !batchTripId) { setBatchRows([]); return; }
        const controller = new AbortController();
        setBatchLoading(true);
        setBatchError("");
        api.get<any[]>("/trip-reservations/options", { params: { trip_id: batchTripId }, signal: controller.signal })
            .then(({ data }) => setBatchRows(data.filter(row => Number(row.pending_payment) > 0).map(row => ({
                ...row, selected: false, payment_type: "efectivo", payment_amount: ""
            })).sort((a, b) => String(a.user_name || "").localeCompare(String(b.user_name || "")))))
            .catch((error: any) => { if (!controller.signal.aborted) setBatchError(error.response?.data?.message || "No se pudieron cargar los miembros con saldo pendiente"); })
            .finally(() => { if (!controller.signal.aborted) setBatchLoading(false); });
        return () => controller.abort();
    }, [showBatchPaymentModal, batchTripId]);

    useEffect(() => {
        if (!selectedMember?.user_id) return;
        const controller = new AbortController();
        setMemberReservations([]);
        setMemberReservationsError("");
        setMemberReservationsLoading(true);
        api.get<any[]>(`/trip-reservations/member/${selectedMember.user_id}/records`, { signal: controller.signal })
            .then(({ data }) => setMemberReservations(data))
            .catch(() => { if (!controller.signal.aborted) setMemberReservationsError("No se pudieron cargar los viajes y pagos del miembro."); })
            .finally(() => { if (!controller.signal.aborted) setMemberReservationsLoading(false); });
        return () => controller.abort();
    }, [selectedMember?.user_id]);

    const openMemberReservations = (member: any, mode: "view" | "edit" | "delete" = "view") => {
        setMemberReservationsMode(mode);
        setSelectedMember(member);
    };
    const closeMemberReservations = () => {
        setSelectedMember(null);
        setMemberReservations([]);
        setMemberReservationsMode("view");
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        const updated = { ...formData, [name]: value };

        const tripId = name === "trip_id" ? value : updated.trip_id;
        const advance = name === "advance_payment" ? value : updated.advance_payment;
        const selectedTrip = trips.find(t => t.id === Number(tripId));

        if (selectedTrip) {
            const cost = Number(selectedTrip.cost);
            const adv = Number(advance) || 0;
            updated.pending_payment = String(Math.max(0, cost - adv));
            if (name === "trip_id") {
                const tripDateRaw = selectedTrip.date;
                updated.due_date = tripDateRaw ? tripDateRaw.substring(0, 10) : "";
            }
        } else if (!tripId) {
            updated.pending_payment = "";
            if (name === "trip_id") updated.due_date = "";
        }

        setFormData(updated);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setListError("");
        const selectedTrip = trips.find(trip => trip.id === Number(formData.trip_id));
        if (selectedTrip && Number(formData.advance_payment) > selectedTrip.cost) {
            alert("El pago no puede ser mayor que el costo del viaje");
            return;
        }

        try {
            const payload = {
                ...formData, user_id: Number(formData.user_id), trip_id: Number(formData.trip_id),
                initial_payment: Number(formData.advance_payment || 0)
            };
            if (editingId) await api.put(`/trip-reservations/${editingId}`, payload);
            else await api.post('/trip-reservations', payload);
        } catch (error: any) {
            setListError(error.response?.data?.message || 'Error al guardar la reserva');
            return;
        }

        setFormOpen(false);
        setEditingId(null);
        setFormData({
            user_id: "",
            trip_id: "",
            register_date: getTodayYMD(),
            advance_payment: "",
            pending_payment: "",
            due_date: ""
        });
        await Promise.all([fetchReservations(), fetchOptions()]).catch(() => setListError("Error al actualizar las reservas"));
    };

    const handleEdit = (res: any) => {
        setFormOpen(true);
        setFormData({
            user_id: res.user_id.toString(),
            trip_id: res.trip_id.toString(),
            register_date: toYMD(res.register_date),
            advance_payment: String(Number(res.advance_payment) - Number(res.total_amortizado || 0)),
            pending_payment: res.pending_payment.toString(),
            due_date: toYMD(res.due_date)
        });
        setEditingId(res.id);
    };

    const handleCancel = () => {
        setEditingId(null);
        setFormData({
            user_id: "",
            trip_id: "",
            register_date: getTodayYMD(),
            advance_payment: "",
            pending_payment: "",
            due_date: ""
        });
    };


    const handleDelete = (reservation: any) => {
        setCancellationReason("");
        setReservationToCancel(reservation);
    };

    const handleCancelReservation = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!reservationToCancel || cancellationReason.trim().length < 5) return;
        setIsCancellingReservation(true);
        try {
            const { data } = await api.delete(`/trip-reservations/${reservationToCancel.id}`, {
                data: { reason: cancellationReason.trim() },
            });
            setMemberReservations((current) => current.filter((reservation) => Number(reservation.id) !== Number(reservationToCancel.id)));
            setReservationToCancel(null);
            setCancellationReason("");
            showAppMessage(`La reserva de ${data.memberName || reservationToCancel.user_name} fue cancelada. Monto total a devolver: $${Number(data.refundAmount || 0).toLocaleString()}.`);
            await Promise.all([fetchReservations(), fetchOptions()]);
        } catch (error: any) {
            setListError(error.response?.data?.message || "No se pudo cancelar la reserva");
        } finally {
            setIsCancellingReservation(false);
        }
    };

    const availableTripsForReservation = useAvailableTrips(trips);

    const selectedReservationForPayment = reservationOptions.find(
        r => r.id === Number(paymentForm.attendance_id)
    );

    const availableReservationsForSelectedTrip = useMemo(() => {
        if (!paymentForm.trip_id) return [];
        return reservationOptions
            .filter(r => r.trip_id === Number(paymentForm.trip_id) && Number(r.pending_payment) > 0)
            .sort((a, b) => (a.user_name || "").localeCompare(b.user_name || ""));
    }, [paymentForm.trip_id, reservationOptions]);

    const handleOpenPaymentModal = () => {
        setPaymentError("");
        setPaymentForm({
            trip_id: "",
            attendance_id: "",
            payment_amount: "",
            payment_date: getTodayYMD(),
            payment_type: "efectivo"
        });
        setShowPaymentModal(true);
    };

    const openBatchPaymentModal = () => {
        setBatchError("");
        setBatchRows([]);
        setBatchTripId(batchTrips[0] ? String(batchTrips[0].id) : "");
        setShowBatchPaymentModal(true);
    };
    const updateBatchRow = (id: number, patch: Record<string, unknown>) => {
        setBatchRows(rows => rows.map(row => Number(row.id) === id ? { ...row, ...patch } : row));
    };
    const handleBatchPaymentSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        setBatchError("");
        const selected = batchRows.filter(row => row.selected);
        if (!selected.length) { setBatchError("Selecciona al menos un miembro"); return; }
        for (const row of selected) {
            const amount = Number(row.payment_amount);
            if (!Number.isFinite(amount) || amount <= 0) { setBatchError(`Ingresa un monto válido para ${row.user_name}`); return; }
            if (amount > Number(row.pending_payment)) { setBatchError(`El monto para ${row.user_name} supera su saldo pendiente`); return; }
        }
        setBatchSubmitting(true);
        try {
            const { data } = await api.post("/temple-amortizations/batch", {
                payments: selected.map(row => ({
                    attendance_id: Number(row.id), payment_amount: Number(row.payment_amount), payment_type: row.payment_type
                }))
            });
            setShowBatchPaymentModal(false);
            showAppMessage(data.message || `Se registraron ${selected.length} pagos`);
            await Promise.all([fetchReservations(), fetchOptions()]);
        } catch (error: any) {
            setBatchError(error.response?.data?.message || "No se pudieron registrar los pagos");
        } finally { setBatchSubmitting(false); }
    };

    const handleClosePaymentModal = () => {
        setShowPaymentModal(false);
        setPaymentError("");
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
            await api.post(`/temple-amortizations`, {
                attendance_id: Number(paymentForm.attendance_id),
                payment_amount: amount,
                payment_date: paymentForm.payment_date,
                payment_type: paymentForm.payment_type
            });
            handleClosePaymentModal();
            await Promise.all([fetchReservations(), fetchOptions()]).catch(() => setListError("Error al actualizar las reservas"));
        } catch (err: any) {
            setPaymentError(err.response?.data?.message || "Error al registrar el pago");
        } finally {
            setIsSubmittingPayment(false);
        }
    };

    const membersWithReservations = users;

    const availableMembersForSelectedTrip = useMemo(() => {
        if (!formData.trip_id) return users;
        const reservedUserIds = new Set(
            reservationOptions
                .filter(r => r.trip_id === Number(formData.trip_id) && r.id !== editingId)
                .map(r => r.user_id)
        );
        return users.filter(u => !reservedUserIds.has(u.id));
    }, [reservationOptions, users, formData.trip_id, editingId]);

    const totalPages = Math.max(1, Math.ceil(totalRecords / recordsPerPage));
    const currentRecords = reservations;

    useEffect(() => {
        if (currentPage > totalPages && totalPages > 0) {
            setCurrentPage(totalPages);
        }
    }, [totalPages, currentPage]);

    const handlePrintReport = useCallback(async (selectedTripId: string) => {
        const printWindow = isAndroidApp() ? null : window.open("", "_blank");
        if (!printWindow && !isAndroidApp()) { setListError("Permite las ventanas emergentes para imprimir"); return; }
        try {
            const { data } = await api.get('/trip-reservations/report', {
                params: {
                    trip_id: selectedTripId || undefined,
                    user_id: filterUserId || undefined,
                    search: searchQuery || undefined,
                }
            });
            const reportRows = data.map((r: any) => ({ ...r, pagado: Number(r.advance_payment), saldo: Number(r.pending_payment) }));
            const groupedByDate = reportRows.reduce((acc: Record<string, { label: string; rows: any[] }>, r: any) => {
                const dateKey = String(r.trip_date).slice(0, 10);
                if (!acc[dateKey]) acc[dateKey] = { label: formatCalendarDate(dateKey), rows: [] };
                acc[dateKey].rows.push(r);
                return acc;
            }, {} as Record<string, { label: string; rows: any[] }>);

            const sortedDates = Object.keys(groupedByDate).sort();

            let body = "";
            let totalRegistrados = 0;
            let totalPagado = 0;
            let totalPendiente = 0;

            sortedDates.forEach(date => {
                const dateGroup = groupedByDate[date].rows;
                const sortedMembers = [...dateGroup].sort((a, b) => (a.user_name || "").localeCompare(b.user_name || ""));

                totalRegistrados += dateGroup.length;
                dateGroup.forEach((r: any) => {
                    totalPagado += r.pagado || 0;
                    totalPendiente += r.saldo || 0;
                });

                body += `<h2>Fecha de Viaje: ${groupedByDate[date].label}</h2><table><thead><tr><th>Miembro</th><th>Documento</th><th>Pagado</th><th>Saldo</th></tr></thead><tbody>`;
                sortedMembers.forEach(res => {
                    body += `<tr><td>${res.user_name}</td><td>${res.user_document || "-"}</td><td>$${(res.pagado || 0).toLocaleString()}</td><td>${res.saldo > 0 ? `$${res.saldo.toLocaleString()}` : "Saldado"}</td></tr>`;
                });
                body += `</tbody></table>`;
            });

            body += `<div style="margin-top:24px;padding:16px 20px;background:#f8f9fa;border:1px solid #dee2e6;border-radius:8px;display:flex;gap:2rem;">
            <div>
            <div><span style="font-size:12px;text-transform:uppercase;color:#888;letter-spacing:0.5px;">Registrados</span><br><strong style="font-size:18px;">${totalRegistrados}</strong></div>
            <div><span style="font-size:12px;text-transform:uppercase;color:#888;letter-spacing:0.5px;">Pagado</span><br><strong style="font-size:18px;">$${totalPagado.toLocaleString()}</strong></div>
            <div><span style="font-size:12px;text-transform:uppercase;color:#888;letter-spacing:0.5px;">Pendiente</span><br><strong style="font-size:18px;">$${totalPendiente.toLocaleString()}</strong></div>
            </div>
        </div>`;

            await openPrintWindow("Reporte de Viajes al Templo", "Rama Arroyo Seco", body, printWindow);
        } catch { printWindow?.close(); setListError("No se pudo generar el reporte"); }
    }, [filterUserId, searchQuery]);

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
                                <Skeleton width="70px" height="1.8rem" />
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="asistencia-page">
            {page.loading && page.loaded && <p role="status">Actualizando resultados...</p>}
            <div className="asistencia-header">
                <div className="asistencia-header-info">
                    <h1><span className="page-title-icon"><FiMapPin /></span> Reservar Viajes</h1>
                    <p>Gestión de reservas y pagos a los viajes al templo</p>
                </div>
                <div className="asistencia-header-actions reservation-header-actions">
                    {role === "admin" && <button type="button" className="btn secondary" onClick={openBatchPaymentModal}>Admin</button>}
                    {canManageModule(readSessionUser(), "pagos-templos") && <button type="button" className="btn primary mobile-header-action mobile-pay" aria-label="Registrar pago" onClick={handleOpenPaymentModal}><FaPlus className="desktop-action-icon" aria-hidden="true" /><TbCoin className="mobile-only-action-icon" aria-hidden="true" /> <span>Pago</span></button>}
                    {canManage && <button type="button" className="btn primary mobile-add" aria-label="Reservar viaje" onClick={() => setFormOpen(true)}>
                        <IoAddOutline className="mobile-only-action-icon" aria-hidden="true" /> <span>Reservar</span>
                    </button>}
                    <button onClick={() => setShowReportModal(true)} className="btn secondary mobile-header-action mobile-print" aria-label="Imprimir"><IoPrintOutline aria-hidden="true" /> <span>Imprimir</span></button>
                </div>
            </div>

            {(listError || options.error || page.error) && <p role="alert" style={{ color: "var(--danger)" }}>{listError || options.error || page.error}</p>}
            <div className="asistencia-stats-grid">
                <div className="asistencia-stat-card">
                    <div className="asistencia-stat-icon blue"><FaCalendarCheck /></div>
                    <div className="asistencia-stat-content">
                        <h3>{page.loading ? "…" : page.total}</h3>
                        <p>Miembros</p>
                    </div>
                </div>
                <div className="asistencia-stat-card">
                    <div className="asistencia-stat-icon green"><FaMoneyBillWave /></div>
                    <div className="asistencia-stat-content">
                        <h3>{page.loading ? "…" : `$${reservationTotals.totalPaid.toLocaleString()}`}</h3>
                        <p>Pagado</p>
                    </div>
                </div>
                <div className="asistencia-stat-card">
                    <div className="asistencia-stat-icon orange"><TbAlertTriangle /></div>
                    <div className="asistencia-stat-content">
                        <h3>{page.loading ? "…" : `$${reservationTotals.totalPending.toLocaleString()}`}</h3>
                        <p>Pendiente</p>
                    </div>
                </div>
                <div className="asistencia-stat-card">
                    <div className="asistencia-stat-icon purple"><IoCarOutline /></div>
                    <div className="asistencia-stat-content">
                        <h3>{page.loading ? "…" : Number(page.summary.totalTrips || 0)}</h3>
                        <p>Viajes</p>
                    </div>
                </div>
            </div>

            <>
                {formOpen && <FormModal title={editingId ? "Editar reserva" : "Agregar reserva"} onClose={() => { handleCancel(); setListError(""); setFormOpen(false); }}>
                    {listError && <p role="alert">{listError}</p>}
                    <form onSubmit={handleSubmit} className="asistencia-form-grid">
                        <div className="form-group">
                            <label>Viaje</label>
                            <select name="trip_id" value={formData.trip_id} onChange={handleChange} required>
                                <option value="">Elegir Viaje</option>
                                {availableTripsForReservation.map(t => <option key={t.id} value={t.id}>{formatCalendarDate(t.date)}</option>)}
                            </select>
                        </div>
                        <div className="form-group">
                            <label>Miembro</label>
                            <select name="user_id" value={formData.user_id} onChange={handleChange} required>
                                <option value="">Elegir Miembro</option>
                                {availableMembersForSelectedTrip.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                            </select>
                        </div>
                        <div className="form-group">
                            <label>Adelanto</label>
                            <input type="number" name="advance_payment" min="0" step="0.01" placeholder="Adelanto inicial" value={formData.advance_payment} onChange={handleChange} />
                        </div>
                        <div className="asistencia-form-actions">
                            <button type="submit" className="btn primary">{editingId ? "Actualizar" : "Reservar"}</button>
                        </div>
                    </form>
                </FormModal>}
            </>

            <div className="asistencia-toolbar">
                <div className="asistencia-search-container">
                    <FiSearch style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                    <input
                        type="text"
                        placeholder="Buscar por miembro o fecha de viaje..."
                        value={searchQuery}
                        onChange={e => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                    />
                    {searchQuery && (
                        <button className="search-clear-btn" onClick={() => setSearchQuery("")} title="Limpiar" aria-label="Limpiar búsqueda">✕</button>
                    )}
                </div>
                <div className="asistencia-filters">
                    <select value={filterTripId} onChange={e => { setFilterTripId(e.target.value); setCurrentPage(1); }}>
                        <option value="">Viajes</option>
                        {trips.map(t => (
                            <option key={t.id} value={t.id}>
                                {formatCalendarDate(t.date)}
                            </option>
                        ))}
                    </select>
                    <select aria-label="Filtrar por estado de pago" value={paymentStatusFilter} onChange={e => { setPaymentStatusFilter(e.target.value as "" | "paid" | "balance"); setCurrentPage(1); }}>
                        <option value="">Estados de Pago</option>
                        <option value="paid">Pagado</option>
                        <option value="balance">Con saldo</option>
                    </select>
                    <select value={filterUserId} onChange={e => { setFilterUserId(e.target.value); setCurrentPage(1); }}>
                        <option value="">Miembros</option>
                        {membersWithReservations.map(u => (
                            <option key={u.id} value={u.id}>
                                {u.name}
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            {showPaymentModal && (
                <FormModal title="Agregar pago" onClose={handleClosePaymentModal} busy={isSubmittingPayment}>
                    <form onSubmit={handlePaymentSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                        <div className="form-group">
                            <label htmlFor="trip_id">Viaje</label>
                            <select name="trip_id" id="trip_id" value={paymentForm.trip_id} onChange={handlePaymentChange} required>
                                <option value="">Elegir viaje</option>
                                {availableTripsForReservation.map(trip => (
                                    <option key={trip.id} value={trip.id}>{formatCalendarDate(trip.date)}</option>
                                ))}
                            </select>
                        </div>

                        {paymentForm.trip_id && (
                            <div className="form-group">
                                <label htmlFor="attendance_id">Miembro</label>
                                <select name="attendance_id" id="attendance_id" value={paymentForm.attendance_id} onChange={handlePaymentChange} required>
                                    <option value="">Elegir miembro</option>
                                    {availableReservationsForSelectedTrip.map(res => (
                                        <option key={res.id} value={res.id}>{res.user_name}</option>
                                    ))}
                                </select>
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

                        <div className="form-group">
                            <label htmlFor="payment_amount">Monto de Pago</label>
                            <input
                                id="payment_amount"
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
                            <label htmlFor="payment_type">Medio de Pago</label>
                            <select name="payment_type" id="payment_type" value={paymentForm.payment_type} onChange={handlePaymentChange}>
                                <option value="efectivo">Efectivo</option>
                                <option value="transferencia">Transferencia</option>
                                <option value="donacion">Donación</option>
                            </select>
                        </div>

                        <div className="form-group">
                            <label htmlFor="payment_date">Fecha de Pago</label>
                            <input
                                id="payment_date"
                                name="payment_date"
                                type="date"
                                value={paymentForm.payment_date}
                                readOnly
                                style={{ background: "var(--bg-body, #f5f5f5)", cursor: "not-allowed", opacity: 0.8 }}
                            />
                        </div>

                        {paymentError && (
                            <p style={{ color: "var(--danger)", margin: 0 }}>{paymentError}</p>
                        )}

                        <div className="form-group full-width" style={{ marginTop: "0.5rem" }}>
                            <button type="submit" className="btn primary" disabled={isSubmittingPayment || !selectedReservationForPayment}>
                                {isSubmittingPayment ? "Pagando..." : "Pagar"}
                            </button>
                            <button type="button" onClick={handleClosePaymentModal} className="btn cancel-btn">Cancelar</button>
                        </div>
                    </form>
                </FormModal>
            )}

            <div className="table-container trip-reservations-table-container">
                <table className="trip-reservations-table">
                    <thead>
                        <tr>
                            <th onClick={() => handleSort("user_name")} className="sortable-header">
                                Miembro
                                <span className="sort-icon">
                                    {sortConfig?.key === "user_name" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                                </span>
                            </th>
                            <th onClick={() => handleSort("trip_date")} className="sortable-header">
                                Viaje
                                <span className="sort-icon">
                                    {sortConfig?.key === "trip_date" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                                </span>
                            </th>
                            <th onClick={() => handleSort("abonos")} className="sortable-header">
                                Abono
                                <span className="sort-icon">
                                    {sortConfig?.key === "abonos" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                                </span>
                            </th>
                            <th onClick={() => handleSort("pagado")} className="sortable-header">
                                Pagado
                                <span className="sort-icon">
                                    {sortConfig?.key === "pagado" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                                </span>
                            </th>
                            <th onClick={() => handleSort("saldo")} className="sortable-header">
                                Saldo
                                <span className="sort-icon">
                                    {sortConfig?.key === "saldo" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                                </span>
                            </th>
                            <th>Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        {currentRecords.map((res) => (
                            <tr key={res.id}>
                                <td>
                                    <span className="record-person-name">{res.user_name}</span>
                                </td>
                                <td>{(res.trips || []).map((trip: any) => <div key={trip.trip_id}>{formatCalendarDate(trip.trip_date)}</div>)}</td>
                                <td>${Number(res.abonos).toLocaleString()}</td>
                                <td>${Number(res.pagado).toLocaleString()}</td>
                                <td>
                                    {Number(res.saldo) > 0 ? (
                                        <span style={{
                                            display: "inline-block",
                                            background: "var(--danger, #e74c3c)",
                                            color: "#fff",
                                            borderRadius: "999px",
                                            padding: "2px 10px",
                                            fontSize: "0.82rem",
                                            fontWeight: 600,
                                        }}>
                                            ${Number(res.saldo).toLocaleString()}
                                        </span>
                                    ) : (
                                        <span style={{ color: "var(--success, #27ae60)", fontWeight: 600 }}>Saldado</span>
                                    )}
                                </td>
                                <td>
                                    <RecordActions>
                                        <ViewRecordButton label={`Ver pagos de ${res.user_name}`} onClick={() => openMemberReservations(res, "view")} />
                                        {canManage && <>
                                            <button className="btn secondary btn-icon" onClick={() => openMemberReservations(res, "edit")} aria-label="Editar"><IoCreateOutline /></button>
                                            <button className="btn secondary btn-icon danger-outline" onClick={() => openMemberReservations(res, "delete")} aria-label="Cancelar reserva"><IoTrashOutline /></button>
                                        </>}
                                    </RecordActions>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {currentRecords.length === 0 && !page.loading && <p style={{ textAlign: "center", color: "var(--text-muted)", padding: "1.25rem" }}>
                {filterTripId
                    ? "No hay reservas registradas para el viaje seleccionado."
                    : filterUserId || searchQuery || paymentStatusFilter
                        ? "No hay miembros que coincidan con los filtros seleccionados."
                        : hasUpcomingProgrammedTrip
                            ? "No hay reservas para los viajes programados."
                            : "No hay viajes programados."}
            </p>}

            <Pagination currentPage={currentPage} totalPages={totalPages} onChange={setCurrentPage} />
            {showReportModal && <ReportFilterModal
                title="Imprimir reservas"
                description="Elige el viaje cuyas reservas quieres incluir en el informe."
                label="Viaje"
                allLabel="Todos los viajes"
                initialValue={filterTripId}
                options={trips.map(trip => ({ value: String(trip.id), label: `${formatCalendarDate(trip.date)}${trip.temple_name ? ` · ${trip.temple_name}` : ""}` }))}
                onClose={() => setShowReportModal(false)}
                onPrint={handlePrintReport}
            />}
            {showBatchPaymentModal && role === "admin" && <FormModal title="Pago por lotes · Admin" className="batch-payment-modal" onClose={() => { if (!batchSubmitting) setShowBatchPaymentModal(false); }} busy={batchSubmitting}>
                <form onSubmit={handleBatchPaymentSubmit} className="batch-payment-form">
                    <div className="form-group">
                        <label htmlFor="batch-payment-trip">Viaje del mes</label>
                        <select id="batch-payment-trip" value={batchTripId} onChange={event => setBatchTripId(event.target.value)} required>
                            <option value="">Elegir viaje</option>
                            {batchTrips.map((trip: any) => <option key={trip.id} value={trip.id}>{formatCalendarDate(trip.date)}{trip.temple_name ? ` · ${trip.temple_name}` : ""}{trip.status ? ` · ${trip.status}` : ""}</option>)}
                        </select>
                        <small>Se muestran los viajes de este mes, programados o ya realizados.</small>
                    </div>
                    {batchError && <p role="alert" className="reservation-cancellation-error">{batchError}</p>}
                    {batchLoading ? <p role="status">Cargando miembros con saldo pendiente…</p> : batchTripId && batchRows.length > 0 ? <div className="table-container batch-payment-table-wrap">
                        <table className="batch-payment-table">
                            <thead><tr><th>Elegir</th><th>Miembro</th><th>Saldo</th><th>Medio de pago</th><th>Monto</th></tr></thead>
                            <tbody>{batchRows.map(row => <tr key={row.id}>
                                <td><input type="checkbox" aria-label={`Seleccionar a ${row.user_name}`} checked={row.selected} onChange={event => updateBatchRow(Number(row.id), { selected: event.target.checked })} /></td>
                                <td>{row.user_name}</td>
                                <td>${Number(row.pending_payment).toLocaleString()}</td>
                                <td><select aria-label={`Medio de pago de ${row.user_name}`} value={row.payment_type} onChange={event => updateBatchRow(Number(row.id), { payment_type: event.target.value })}>
                                    <option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="donacion">Donación</option>
                                </select></td>
                                <td><input aria-label={`Monto para ${row.user_name}`} type="number" min="0.01" max={Number(row.pending_payment)} step="0.01" value={row.payment_amount} onChange={event => updateBatchRow(Number(row.id), { payment_amount: event.target.value })} placeholder="Monto" /></td>
                            </tr>)}</tbody>
                        </table>
                    </div> : batchTripId ? <p>No hay miembros con saldo pendiente para este viaje.</p> : <p>Este mes no hay viajes disponibles para registrar pagos.</p>}
                    <div className="reservation-cancellation-actions">
                        <button type="button" className="btn cancel-btn" disabled={batchSubmitting} onClick={() => setShowBatchPaymentModal(false)}>Cancelar</button>
                        <button type="submit" className="btn primary" disabled={batchSubmitting || batchLoading || !batchRows.some(row => row.selected)}>{batchSubmitting ? "Guardando…" : "Registrar pagos"}</button>
                    </div>
                </form>
            </FormModal>}
            {reservationToCancel && <FormModal title="Cancelar reserva" className="reservation-cancellation-modal" onClose={() => { if (!isCancellingReservation) setReservationToCancel(null); }} busy={isCancellingReservation}>
                <form onSubmit={handleCancelReservation} className="reservation-cancellation-form">
                    <div className="reservation-cancellation-warning" role="alert">
                        <TbAlertTriangle aria-hidden="true" />
                        <div><strong>Se eliminará esta reserva</strong><p>La reserva de {reservationToCancel.user_name} se quitará del viaje. Esta acción no se puede deshacer.</p></div>
                    </div>
                    <div className="reservation-refund-summary">
                        <span>Total pagado · monto a devolver</span>
                        <strong>${Math.max(Number(reservationToCancel.advance_payment ?? reservationToCancel.pagado ?? 0), Number(reservationToCancel.total_amortizado ?? 0)).toLocaleString()}</strong>
                    </div>
                    <div className="reservation-cancellation-reason">
                        <label htmlFor="reservation-cancellation-reason">Motivo de la cancelación</label>
                        <textarea id="reservation-cancellation-reason" value={cancellationReason} onChange={event => setCancellationReason(event.target.value)} minLength={5} maxLength={1000} rows={4} required placeholder="Explica por qué se cancela esta reserva" />
                        <small>Este motivo quedará registrado en Auditorías. {cancellationReason.length}/1000</small>
                    </div>
                    {listError && <p className="reservation-cancellation-error" role="alert">{listError}</p>}
                    <div className="reservation-cancellation-actions">
                        <button type="button" className="btn cancel-btn" onClick={() => setReservationToCancel(null)} disabled={isCancellingReservation}>Volver</button>
                        <button type="submit" className="btn danger" disabled={isCancellingReservation || cancellationReason.trim().length < 5}>{isCancellingReservation ? "Cancelando…" : "Eliminar reserva"}</button>
                    </div>
                </form>
            </FormModal>}
            {selectedMember && <FormModal title={`${memberReservationsMode === "view" ? "Pagos y reservas de" : memberReservationsMode === "edit" ? "Editar reserva ·" : "Cancelar reserva ·"} ${selectedMember.user_name}`} onClose={closeMemberReservations}>
                {memberReservationsLoading && <p role="status">Cargando viajes y pagos…</p>}
                {memberReservationsError && <p role="alert">{memberReservationsError}</p>}
                {!memberReservationsLoading && !memberReservationsError && memberReservations.length > 0 && <div className="reservation-member-details">
                    <p><strong>Documento:</strong> {selectedMember.user_document || "—"}</p>
                    {memberReservations.map((reservation) => {
                        const payments = Array.isArray(reservation.payments) ? reservation.payments : [];
                        const totalInstallments = Number(reservation.total_amortizado || 0);
                        const initialAdvance = Math.max(0, Number(reservation.advance_payment || 0) - totalInstallments);
                        return <section className="reservation-member-detail-trip" key={reservation.id}>
                            <h3>{reservation.temple_name || "Viaje al templo"} · {formatCalendarDate(reservation.trip_date)}</h3>
                            <div className="reservation-member-detail-summary">
                                <span>Adelanto inicial: <strong>${initialAdvance.toLocaleString()}</strong></span>
                                <span>Abonos: <strong>${totalInstallments.toLocaleString()}</strong></span>
                                <span>Pagado: <strong>${Number(reservation.advance_payment).toLocaleString()}</strong></span>
                                <span>Saldo: <strong>${Number(reservation.pending_payment).toLocaleString()}</strong></span>
                            </div>
                            {payments.length > 0 ? <div className="table-container reservation-member-payments">
                                <table aria-label={`Pagos del viaje ${formatCalendarDate(reservation.trip_date)}`}>
                                    <thead><tr><th>Fecha</th><th>Abono</th><th>Medio</th></tr></thead>
                                    <tbody>{payments.map((payment: any) => <tr key={payment.id}>
                                        <td>{formatCalendarDate(payment.payment_date)}</td><td>${Number(payment.payment_amount).toLocaleString()}</td><td>{payment.payment_type}</td>
                                    </tr>)}</tbody>
                                </table>
                            </div> : <p>Sin abonos registrados para este viaje.</p>}
                            {memberReservationsMode !== "view" && canManage && <div className="reservation-member-detail-actions"><RecordActions>
                                {memberReservationsMode === "edit"
                                    ? <button type="button" className="btn secondary btn-icon" aria-label="Editar esta reserva" onClick={() => { closeMemberReservations(); handleEdit(reservation); }}><IoCreateOutline aria-hidden="true" /></button>
                                    : <button type="button" className="btn secondary btn-icon danger-outline" aria-label="Cancelar esta reserva" onClick={() => handleDelete(reservation)}><IoTrashOutline aria-hidden="true" /></button>}
                            </RecordActions></div>}
                        </section>;
                    })}
                </div>}
                {!memberReservationsLoading && !memberReservationsError && !memberReservations.length && <p>Este miembro no tiene reservas registradas.</p>}
            </FormModal>}
        </div>
    );
}
