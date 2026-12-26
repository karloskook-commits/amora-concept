"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { startVisiblePolling } from "@/lib/visible-polling";
import { ACCOUNT_CHANGED_MESSAGE, accountMarker, EXPECTED_ACCOUNT_HEADER, GUEST_CART_TRANSFER_KEY, SESSION_CHANGE_KEY, sameAccount } from "@/lib/session-identity";

export type SessionUser = { id: string; name: string; email: string; role: string; phone: string; active: boolean };
type Session = { user: SessionUser | null | undefined; request: (input: string, init?: RequestInit) => Promise<Response> };
const Context = createContext<Session | null>(null);

export function notifySessionChanged(newUserId?: string, fromGuest = false) {
  // Keep authentication in HttpOnly cookies. Cross-tab signal contains no token
  // or profile data. A guest bag may be carried over only by the signing-in tab.
  try {
    if (fromGuest && newUserId) sessionStorage.setItem(GUEST_CART_TRANSFER_KEY, newUserId);
    else sessionStorage.removeItem(GUEST_CART_TRANSFER_KEY);
  } catch { /* Storage may be disabled. Login still works. */ }
  try { localStorage.setItem(SESSION_CHANGE_KEY, String(Date.now()) + ":" + Math.random()); } catch {}
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined);
  const baseline = useRef<SessionUser | null | undefined>(undefined);
  const blocked = useRef(false);
  const [changed, setChanged] = useState(false);
  const [failure, setFailure] = useState(false);

  const block = useCallback(() => {
    blocked.current = true;
    setChanged(true);
  }, []);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (blocked.current) return;
    try {
      const r = await fetch("/api/auth/me", { cache: "no-store", signal });
      if (!r.ok) throw new Error("Sessão indisponível");
      const data = await r.json();
      if (signal?.aborted || blocked.current) return;
      const current: SessionUser | null = data.user?.active && typeof data.user.id === "string" ? data.user : null;
      if (baseline.current === undefined) {
        baseline.current = current;
        setUser(current);
      } else if (!sameAccount(baseline.current, current)) {
        block();
      }
      setFailure(false);
    } catch {
      if (!signal?.aborted && baseline.current === undefined) setFailure(true);
    }
  }, [block]);

  useEffect(() => {
    const stop = startVisiblePolling(refresh, 15000);
    const onChange = (e: StorageEvent) => {
      if (e.key === SESSION_CHANGE_KEY) block();
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void refresh();
    };
    window.addEventListener("storage", onChange);
    window.addEventListener("pageshow", onPageShow);
    return () => { stop(); window.removeEventListener("storage", onChange); window.removeEventListener("pageshow", onPageShow); };
  }, [block, refresh]);

  const request = useCallback(async (input: string, init?: RequestInit) => {
    const expected = user;
    if (blocked.current || expected === undefined) {
      return Response.json({ error: ACCOUNT_CHANGED_MESSAGE }, { status: 409 });
    }
    // Never attach this marker outside the site's own API.
    if (!input.startsWith("/api/")) throw new Error("Consulta de conta inválida.");
    const headers = new Headers(init?.headers);
    headers.set(EXPECTED_ACCOUNT_HEADER, accountMarker(expected?.id));
    const r = await fetch(input, { ...init, headers, cache: "no-store" });
    if (r.status === 401 || r.status === 403 || r.status === 409) void refresh();
    // A late result may not be displayed after the tab is blocked.
    if (blocked.current) return Response.json({ error: ACCOUNT_CHANGED_MESSAGE }, { status: 409 });
    return r;
  }, [user, refresh]);

  const privatePage = /^\/(admin|conta|carrinho|favoritos)(\/|$)/.test(path);
  if (changed) return <section className="section page-container" role="alert">
    <h1 className="page-title">Sua sessão mudou</h1>
    <p>{ACCOUNT_CHANGED_MESSAGE}</p>
    <p>Para usar contas diferentes ao mesmo tempo, utilize outro navegador, perfil ou janela anônima.</p>
    <button className="button" onClick={() => window.location.reload()}>Atualizar e conferir conta</button>
  </section>;
  if (privatePage && user === undefined) return <section className="section page-container">
    <p role="status">{failure ? "Não foi possível verificar sua sessão." : "Verificando sua conta..."}</p>
    {failure && <button className="button" onClick={() => void refresh()}>Tentar novamente</button>}
  </section>;
  // The server-rendered public storefront remains visible without JavaScript.
  return <Context.Provider value={{ user, request }}>{children}</Context.Provider>;
}

export function useSession() {
  const context = useContext(Context);
  if (!context) throw new Error("SessionProvider ausente");
  return context;
}
