"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./ConfirmDialog.module.css";

export type ConfirmOptions = {
  confirmLabel?: string;
  cancelLabel?: string;
  /** Ações que descartam dados: o botão de confirmação fica em destaque de alerta. */
  danger?: boolean;
};

export type AskConfirm = (message: string, options?: ConfirmOptions) => Promise<boolean>;

type Pending = { message: string; options: ConfirmOptions; resolve: (ok: boolean) => void };

const ConfirmContext = createContext<AskConfirm | null>(null);

/** Substitui window.confirm por um diálogo do próprio site. Envolva a página
 * que usa useConfirm(). Só um diálogo fica aberto por vez. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);

  const askConfirm = useCallback<AskConfirm>((message, options = {}) => new Promise<boolean>((resolve) => {
    // Se outra confirmação já estava aberta, ela é recusada para não ficar pendurada.
    pendingRef.current?.resolve(false);
    const next: Pending = { message, options, resolve };
    pendingRef.current = next;
    setPending(next);
  }), []);

  const close = useCallback((ok: boolean) => {
    pendingRef.current?.resolve(ok);
    pendingRef.current = null;
    setPending(null);
  }, []);

  useEffect(() => {
    if (!pending) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, close]);

  return (
    <ConfirmContext.Provider value={askConfirm}>
      {children}
      {pending && (
        <div className={styles.backdrop} onClick={() => close(false)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-describedby="confirm-dialog-message"
            className={styles.dialog}
            onClick={(event) => event.stopPropagation()}
          >
            <p id="confirm-dialog-message" className={styles.message}>{pending.message}</p>
            <div className={styles.actions}>
              <button type="button" className="button button-outline button-small" autoFocus onClick={() => close(false)}>
                {pending.options.cancelLabel ?? "Cancelar"}
              </button>
              <button
                type="button"
                className={`button button-small ${pending.options.danger ? styles.danger : ""}`}
                onClick={() => close(true)}
              >
                {pending.options.confirmLabel ?? "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): AskConfirm {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error("useConfirm precisa estar dentro de ConfirmProvider.");
  return ask;
}
