import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import api from "../api";
import { limpiarSesion } from "../utils/sesion";
import { readSessionUser } from "../utils/access";

const AUTH_REFRESH_COOLDOWN_MS = 60_000;

function readTokenExpirationMs(token: string): number | null {
  try {
    const encodedPayload = token.split(".")[1];
    if (!encodedPayload) return 0;
    const base64 = encodedPayload.replace(/-/g, "+").replace(/_/g, "/");
    const paddedBase64 = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const binaryPayload = atob(paddedBase64);
    const bytes = Uint8Array.from(binaryPayload, (character) => character.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return 0;
  }
}

export default function SessionMonitor() {
  const { pathname } = useLocation();
  const lastAuthCheckRef = useRef<{ token: string; at: number }>({ token: "", at: 0 });

  useEffect(() => {
    const controller = new AbortController();
    const token = localStorage.getItem("token");
    if (!token) return;
    const activeToken: string = token;

    const expMs = readTokenExpirationMs(activeToken);

    function expire() {
      if (controller.signal.aborted || localStorage.getItem("token") !== activeToken) return;
      void limpiarSesion();
      window.history.replaceState(window.history.state, "", "/iniciar-sesion?sesion=expirada");
      window.dispatchEvent(new PopStateEvent("popstate"));
    }

    function checkExpiration() {
      if (expMs !== null && Date.now() >= expMs) expire();
    }

    function refresh(force = false) {
      checkExpiration();
      if (!navigator.onLine || localStorage.getItem("token") !== activeToken) return;
      const now = Date.now();
      if (!force && lastAuthCheckRef.current.token === activeToken && now - lastAuthCheckRef.current.at < AUTH_REFRESH_COOLDOWN_MS) {
        return;
      }
      lastAuthCheckRef.current = { token: activeToken, at: now };
      void api.get("/auth/me", { signal: controller.signal }).then(({ data }) => {
        const current = readSessionUser();
        if (!current || current.id !== data.id || current.role !== data.role ||
            current.permissions?.some(module => !data.permissions?.includes(module))) expire();
      }).catch(() => undefined);
    }

    refresh();
    const onOnline = () => refresh(true);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", checkExpiration);

    let timer: number | undefined;
    if (expMs !== null) {
      const remainingMs = Math.max(0, expMs - Date.now());
      if (remainingMs === 0) {
        expire();
      } else {
        timer = window.setTimeout(checkExpiration, Math.min(remainingMs + 50, 2_147_483_647));
      }
    }

    return () => {
      controller.abort();
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", checkExpiration);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [pathname]);

  return null;
}
