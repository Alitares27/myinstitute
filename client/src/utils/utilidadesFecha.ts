export const parseLocalDate = (dateString?: string | null): Date | null => {
  if (!dateString) return null;

  const datePart = dateString.split("T")[0].split(" ")[0];
  if (!datePart || !datePart.includes("-")) return null;


  if ((dateString.includes("T") || dateString.includes(" ")) && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(dateString.trim())) {
    const instant = new Date(dateString.trim().replace(" ", "T"));
    if (Number.isNaN(instant.getTime())) return null;
    return new Date(instant.getFullYear(), instant.getMonth(), instant.getDate());
  }

  const [year, month, day] = datePart.split("-").map(Number);
  if (!year || !month || !day) return null;

  const parsed = new Date(year, month - 1, day);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) return null;
  return parsed;
};

export const formatDateTime = (dateString?: string | null): string => {
  if (!dateString) return "—";

  const cleaned = dateString.replace(" ", "T");
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(cleaned)) {
    const instant = new Date(cleaned);
    if (Number.isNaN(instant.getTime())) return dateString;
    return new Intl.DateTimeFormat("es-AR", {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(instant).replace(/\./g, "");
  }

  const match = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return dateString;

  const [, year, month, day, hour, minute] = match;

  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const monthName = months[Number(month) - 1];

  return `${day} ${monthName} ${year}, ${hour}:${minute}`;
};

export const formatDateTimeLong = (dateString?: string | null): string => {
  if (!dateString) return "—";

  const cleaned = dateString.replace(" ", "T");
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(cleaned)) {
    const instant = new Date(cleaned);
    if (Number.isNaN(instant.getTime())) return dateString;
    const date = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric" }).format(instant);
    const time = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant);
    return `${date}, ${time}`;
  }

  const match = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return dateString;

  const [, year, month, day, hour, minute] = match;

  const months = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const monthName = months[Number(month) - 1];

  return `${Number(day)} de ${monthName} ${year}, ${hour}:${minute}`;
};

export const formatDate = (dateString?: string | null, options?: Intl.DateTimeFormatOptions): string => {
  const d = parseLocalDate(dateString);
  if (!d || isNaN(d.getTime())) return "Sin fecha";
  return d.toLocaleDateString("es-AR", options || { day: "2-digit", month: "2-digit", year: "numeric" });
};

/** Formats a calendar date without interpreting it as a UTC instant. */
export const formatCalendarDate = (dateString?: string | null, options?: Intl.DateTimeFormatOptions): string =>
  formatDate(dateString ? dateString.slice(0, 10) : dateString, options);

export const toYMD = (dateString?: string | null): string => {
  const d = parseLocalDate(dateString);
  if (!d || isNaN(d.getTime())) return "";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const businessDate = (now = new Date()): string => {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
