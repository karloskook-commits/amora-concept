"use client";
import { useSession } from "./SessionProvider";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { addressInput, formatAddressZip, states } from "@/lib/address-input";
import styles from "./AddressBook.module.css";

export type Address = {
  id: string; label: string; recipient: string; street: string; number: string;
  neighborhood: string; complement: string; city: string; state: string;
  zipCode: string; phone: string; isPrimary: boolean;
};
type Draft = Omit<Address, "id">;
type Props = {
  addresses: Address[]; user: { name: string; phone: string }; selectedId?: string;
  compact?: boolean; disabled?: boolean;
  onChange: (addresses: Address[], selectedId?: string) => void;
  onBusy?: (busy: boolean) => void;
};
const empty = (user: Props["user"], first: boolean): Draft => ({
  label: first ? "Principal" : "", recipient: user.name, phone: user.phone || "", zipCode: "",
  street: "", number: "", neighborhood: "", complement: "", city: "", state: "", isPrimary: first,
});
export default function AddressBook({ addresses, user, selectedId, compact, disabled, onChange, onBusy }: Props) {
  const { request } = useSession();
  const [editor, setEditor] = useState<"new" | Address | null>(null);
  const [toDelete, setToDelete] = useState<Address | null>(null);
  const [draft, setDraft] = useState<Draft>(() => empty(user, !addresses.length));
  const [saving, setSaving] = useState(false);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const deletionDialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const locked = disabled || saving || looking;

  useEffect(() => {
    if (editor && !dialog.current?.open) dialog.current?.showModal();
    if (!editor && dialog.current?.open) dialog.current.close();
  }, [editor]);
  useEffect(() => {
    if (toDelete && !deletionDialog.current?.open) deletionDialog.current?.showModal();
    if (!toDelete && deletionDialog.current?.open) deletionDialog.current.close();
  }, [toDelete]);

  function open(address?: Address) {
    if (locked) return;
    setError(""); setMessage("");
    setDraft(address ? { label: address.label, recipient: address.recipient, phone: address.phone,
      zipCode: formatAddressZip(address.zipCode), street: address.street, number: address.number,
      neighborhood: address.neighborhood, complement: address.complement, city: address.city,
      state: address.state, isPrimary: address.isPrimary } : empty(user, !addresses.length));
    setEditor(address || "new");
  }
  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft(old => ({ ...old, [key]: value })); setError("");
  }
  async function lookup() {
    if (locked) return;
    if (draft.zipCode.replace(/\D/g, "").length !== 8) { setError("Informe um CEP com 8 dígitos."); return; }
    setLooking(true); setError("");
    try {
      const r = await fetch(`/api/cep/${draft.zipCode.replace(/\D/g, "")}`, { cache: "no-store" });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "CEP não encontrado.");
      setDraft(old => ({ ...old, street: data.street || "", neighborhood: data.neighborhood || "", city: data.city, state: data.state }));
      setMessage("CEP encontrado. Confira os dados e preencha número e complemento.");
    } catch (e) { setError(e instanceof Error ? e.message : "Falha na consulta do CEP."); }
    finally { setLooking(false); }
  }
  async function mutate(url: string, method: string, body: unknown, success: string, prefer?: string) {
    if (lock.current || disabled) return;
    lock.current = true; setSaving(true); onBusy?.(true); setError(""); setMessage("");
    try {
      const r = await request(url, { method, ...(body === undefined ? {} : {
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }) });
      const data = await r.json();
      if (!r.ok || !Array.isArray(data.addresses)) throw new Error(data.error || "Não foi possível atualizar os endereços.");
      onChange(data.addresses, prefer || (method === "POST" ? data.address?.id : undefined));
      setEditor(null); setToDelete(null); setMessage(success);
    } catch (e) { setError(e instanceof Error ? e.message : "Erro de conexão. Tente novamente."); }
    finally { lock.current = false; setSaving(false); onBusy?.(false); }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (locked || !editor) return;
    const parsed = addressInput.safeParse(draft);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message || "Confira o endereço."); return; }
    const isNew = editor === "new";
    void mutate(isNew ? "/api/addresses" : `/api/addresses/${editor.id}`, isNew ? "POST" : "PATCH", parsed.data,
      isNew ? "Endereço cadastrado." : "Endereço atualizado.", isNew ? undefined : editor.id);
  }
  const visible = compact ? addresses.filter(a => a.id === selectedId) : addresses;
  return <div className={styles.book}>
    {!compact && !addresses.length && <p>Você ainda não tem endereços cadastrados.</p>}
    {visible.map(a => <div key={a.id} className={compact ? styles.compact : styles.address}>
      {!compact && <><div className={styles.heading}><strong>{a.label}</strong>{a.isPrimary && <span className={styles.primary}>Principal</span>}</div>
        <p>{a.recipient}<br/>{a.street}, {a.number}{a.complement ? ` · ${a.complement}` : ""}<br/>{a.neighborhood} — {a.city}/{a.state}<br/>CEP {formatAddressZip(a.zipCode)}</p></>}
      <div className={styles.actions}>
        <button type="button" className={styles.action} disabled={locked} onClick={() => open(a)}>Editar</button>
        {!a.isPrimary && <button type="button" className={styles.action} disabled={locked} onClick={() =>
          void mutate(`/api/addresses/${a.id}`, "PATCH", { action: "makePrimary" }, "Endereço principal atualizado.", a.id)}>Tornar principal</button>}
        <button type="button" className={styles.delete} disabled={locked} onClick={() => { setError(""); setMessage(""); setToDelete(a); }}>Excluir</button>
      </div>
    </div>)}
    <button type="button" className="button button-outline full-button" disabled={locked} onClick={() => open()}>+ Cadastrar endereço</button>
    {!editor && !toDelete && (error || message) && <p className={error ? styles.error : styles.success} role={error ? "alert" : "status"}>{error || message}</p>}
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="address-book-title" onCancel={e => { e.preventDefault(); if (!locked) { setEditor(null); setError(""); } }}>
      <div className={styles.heading}><h2 id="address-book-title">{editor === "new" ? "Cadastrar endereço" : "Editar endereço"}</h2><button type="button" className={styles.close} aria-label="Fechar" disabled={locked} onClick={() => { setEditor(null); setError(""); }}>×</button></div>
      <form className="stack-form" onSubmit={save} noValidate>
        <fieldset disabled={locked} className="stack-form">
          <label>Nome do endereço<input autoFocus required value={draft.label} onChange={e => change("label", e.target.value)}/></label>
          <label>Destinatário<input required autoComplete="name" value={draft.recipient} onChange={e => change("recipient", e.target.value)}/></label>
          <label>Telefone com DDD<input type="tel" required autoComplete="tel" value={draft.phone} onChange={e => change("phone", e.target.value)}/></label>
          <div className={styles.cep}><label>CEP<input required inputMode="numeric" autoComplete="postal-code" maxLength={9} value={draft.zipCode} onChange={e => change("zipCode", formatAddressZip(e.target.value))}/></label>
            <button type="button" className="button button-outline" disabled={locked} onClick={lookup}>{looking ? "Buscando..." : "Buscar CEP"}</button></div>
          <div className={styles.two}><label>Rua ou avenida<input required autoComplete="address-line1" value={draft.street} onChange={e => change("street", e.target.value)}/></label>
            <label>Número<input required placeholder="123 ou S/N" value={draft.number} onChange={e => change("number", e.target.value)}/></label></div>
          <label>Complemento (opcional)<input autoComplete="address-line2" value={draft.complement} onChange={e => change("complement", e.target.value)}/></label>
          <label>Bairro<input required value={draft.neighborhood} onChange={e => change("neighborhood", e.target.value)}/></label>
          <div className={styles.two}><label>Cidade<input required value={draft.city} onChange={e => change("city", e.target.value)}/></label>
            <label>Estado<select required value={draft.state} onChange={e => change("state", e.target.value)}><option value="">Selecione a UF</option>{states.map(state => <option key={state}>{state}</option>)}</select></label></div>
          {editor && editor !== "new" && editor.isPrimary ? <p className={styles.hint}>Este é o endereço principal. Para alterá-lo, escolha outro endereço como principal.</p> :
            <label className="check-label"><input type="checkbox" checked={draft.isPrimary} onChange={e => change("isPrimary", e.target.checked)}/> Definir como principal</label>}
          {error && <p className={styles.error} role="alert">{error}</p>}
          {!error && message && <p className={styles.success} role="status">{message}</p>}
          <div className={styles.dialogActions}><button type="button" className="button button-outline" onClick={() => { setEditor(null); setError(""); setMessage(""); }}>Cancelar</button><button type="submit" className="button">{saving ? "Salvando..." : "Salvar endereço"}</button></div>
        </fieldset>
      </form>
    </dialog>
    <dialog ref={deletionDialog} className={styles.dialog} aria-labelledby="delete-address-title" onCancel={e => { e.preventDefault(); if (!saving) { setToDelete(null); setError(""); } }}>
      <h2 id="delete-address-title">Excluir endereço?</h2>
      <p>Deseja excluir <strong>{toDelete?.label}</strong> dos seus endereços? Os dados de pedidos anteriores serão preservados.</p>
      {toDelete?.isPrimary && addresses.length > 1 && <p className={styles.hint}>Outro endereço será definido automaticamente como principal. Você poderá alterá-lo depois.</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.dialogActions}>
        <button autoFocus type="button" className="button button-outline" disabled={saving} onClick={() => { setToDelete(null); setError(""); }}>Cancelar</button>
        <button type="button" className={styles.danger} disabled={saving || !toDelete} onClick={() => {
          if (toDelete) void mutate(`/api/addresses/${toDelete.id}`, "DELETE", undefined, "Endereço excluído.");
        }}>{saving ? "Excluindo..." : "Excluir endereço"}</button>
      </div>
    </dialog>
  </div>;
}
