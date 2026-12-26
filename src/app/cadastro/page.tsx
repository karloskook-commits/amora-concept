
"use client";

import Link from "next/link";
import { useSession, notifySessionChanged } from "@/components/SessionProvider";
import { useState } from "react";

export default function RegisterPage() {
  const { user } = useSession();
  const [step, setStep] = useState(1);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [form, setForm] = useState({
    name: "",
    email: "",
    confirmEmail: "",
    phone: "",
    password: "",
    confirmPassword: "",
    acceptedTerms: false,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function change(e: React.ChangeEvent<HTMLInputElement>) {
    setForm({
      ...form,
      [e.target.name]:
        e.target.type === "checkbox"
          ? e.target.checked
          : e.target.value,
    });
    setError("");
  }

  const passwordRules = [
    { label: "Mínimo de 8 caracteres", valid: form.password.length >= 8 },
    { label: "Uma letra maiúscula", valid: /[A-Z]/.test(form.password) },
    { label: "Uma letra minúscula", valid: /[a-z]/.test(form.password) },
    { label: "Um número", valid: /\d/.test(form.password) },
    {
      label: "Um caractere especial",
      valid: /[^A-Za-z0-9]/.test(form.password),
    },
  ];

  const passwordValid = passwordRules.every((rule) => rule.valid);

  function nextStep() {
    if (form.name.trim().length < 3) {
      setError("Informe seu nome completo.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      setError("Informe um e-mail válido.");
      return;
    }

    if (
      form.email.trim().toLowerCase() !==
      form.confirmEmail.trim().toLowerCase()
    ) {
      setError("Os e-mails informados não coincidem.");
      return;
    }

    setError("");
    setStep(2);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();

    if (step !== 2) return;

    if (!passwordValid) {
      setError("Sua senha ainda não atende a todos os requisitos.");
      return;
    }

    if (form.password !== form.confirmPassword) {
      setError("As senhas informadas não coincidem.");
      return;
    }

    if (!form.acceptedTerms) {
      setError("Você precisa aceitar os termos para continuar.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          phone: form.phone,
          password: form.password,
          acceptedTerms: form.acceptedTerms,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Não foi possível criar sua conta.");
        return;
      }

      notifySessionChanged(data.user.id, user === null);
      window.location.href = "/conta";
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-wrap">
      <form
        className="form-card"
        onSubmit={submit}
        noValidate
      >
        <span className="eyebrow">FAÇA PARTE DA AMORA</span>
        <h1>Crie sua conta</h1>

        <p className="register-step">
          Etapa {step} de 2 —{" "}
          {step === 1 ? "Dados pessoais" : "Segurança da conta"}
        </p>

        {step === 1 && (
          <>
            <label>
              Nome completo
              <input
                name="name"
                autoComplete="name"
                required
                value={form.name}
                onChange={change}
              />
            </label>

            <label>
              E-mail
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                value={form.email}
                onChange={change}
              />
            </label>

            <label>
              Confirme seu e-mail
              <input
                name="confirmEmail"
                type="email"
                required
                value={form.confirmEmail}
                onChange={change}
              />
            </label>

            <label>
              Telefone
              <input
                name="phone"
                type="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={change}
              />
            </label>
          </>
        )}

        {step === 2 && (
          <>
            <label>
              Senha
              <div className="password-field">
                <input
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={form.password}
                  onChange={change}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                >
                  {showPassword ? "Ocultar" : "Mostrar"}
                </button>
              </div>
            </label>

            <div className="password-rules">
              <p>Sua senha precisa conter:</p>
              {passwordRules.map((rule) => (
                <p
                  key={rule.label}
                  className={rule.valid ? "rule-valid" : "rule-pending"}
                >
                  {rule.valid ? "✓" : "○"} {rule.label}
                </p>
              ))}
            </div>

            <label>
              Confirme sua senha
              <div className="password-field">
                <input
                  name="confirmPassword"
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={form.confirmPassword}
                  onChange={change}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() =>
                    setShowConfirmPassword(!showConfirmPassword)
                  }
                  aria-label={
                    showConfirmPassword ? "Ocultar senha" : "Mostrar senha"
                  }
                >
                  {showConfirmPassword ? "Ocultar" : "Mostrar"}
                </button>
              </div>
            </label>

            <label className="check-label">
              <input
                name="acceptedTerms"
                type="checkbox"
                checked={form.acceptedTerms}
                onChange={change}
              />
              Aceito os termos e a{" "}
              <Link href="/privacidade">política de privacidade</Link>.
            </label>
          </>
        )}

        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}

        {step === 1 ? (
          <button
            type="button"
            className="button"
            onClick={nextStep}
          >
            Avançar
          </button>
        ) : (
          <>
            <button
              type="submit"
              className="button"
              disabled={busy || !form.acceptedTerms || !passwordValid}
            >
              {busy ? "Criando conta..." : "Criar minha conta"}
            </button>

            <button
              type="button"
              className="register-back"
              disabled={busy}
              onClick={() => {
                setStep(1);
                setError("");
              }}
            >
              ← Voltar para os dados pessoais
            </button>
          </>
        )}

        <p>
          Já possui cadastro? <Link href="/login">Entrar</Link>
        </p>

        <p>
          <Link href="/">← Voltar para a loja</Link>
        </p>
      </form>
    </section>
  );
}
