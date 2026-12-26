"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useSession, notifySessionChanged } from "./SessionProvider";
import { useCart } from "@/components/CartProvider";
import styles from "./store-navigation.module.css";

const links = [
  { label: "Início", href: "/" },
  { label: "Peças", href: "/produtos" },
  { label: "Scrubs", href: "/produtos?categoria=scrubs" },
  { label: "Fitness", href: "/produtos?categoria=fitness" },
  { label: "Sobre", href: "/sobre" },
];

function NavigationLinks({ pathname, category }: { pathname: string; category: string | null }) {
  const activeHref = pathname.startsWith("/produto/")
    ? "/produtos"
    : pathname === "/produtos"
      ? category === "scrubs" || category === "fitness"
        ? `/produtos?categoria=${category}`
        : "/produtos"
      : pathname;
  return (
    <nav aria-label="Menu da loja">
      {links.map(link => {
        const active = activeHref === link.href;
        return <Link key={link.href} href={link.href}
          className={active ? styles.active : undefined}
          aria-current={active ? (pathname.startsWith("/produto/") || (pathname === "/produtos" && category && !link.href.includes("?")) ? "location" : "page") : undefined}>
          {link.label}
        </Link>;
      })}
    </nav>
  );
}

function Navigation({ pathname }: { pathname: string }) {
  const params = useSearchParams();
  return <NavigationLinks pathname={pathname} category={params.get("categoria")}/>;
}

export default function Header() {
  const pathname = usePathname();
  const { count } = useCart();
  const { user, request } = useSession();
  const [logoutError, setLogoutError] = useState("");
  async function logout() {
    const r = await request("/api/auth/logout", { method: "POST" });
    if (!r.ok) { setLogoutError("Não foi possível sair. Confira a sessão e tente novamente."); return; }
    notifySessionChanged();
    location.href = "/";
  }

  const accountActive = user?.role === "ADMIN"
    ? pathname === "/admin" || pathname.startsWith("/admin/")
    : pathname === "/conta" || pathname.startsWith("/conta/");

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/" className="brand"><span>Amora</span><small>CONCEPT</small></Link>
        <Suspense fallback={<NavigationLinks pathname={pathname} category={null}/>}>
          <Navigation pathname={pathname}/>
        </Suspense>
        <div className={`header-actions ${styles.accountActions}`}>
          <Link href="/favoritos" aria-label="Favoritos" className={pathname === "/favoritos" ? styles.active : undefined} aria-current={pathname === "/favoritos" ? "page" : undefined}>♡</Link>
          <Link href="/carrinho" aria-label={`Sacola de compras, ${count} itens`} className={pathname === "/carrinho" ? styles.active : undefined} aria-current={pathname === "/carrinho" ? "page" : undefined}>Sacola (<span aria-live="polite">{count}</span>)</Link>
          {logoutError && <small role="alert">{logoutError}</small>}
          {user ? <>
            <Link href="/conta#pedidos" className={styles.ordersShortcut}>Meus pedidos</Link>
            <Link href={user.role === "ADMIN" ? "/admin" : "/conta"} className={accountActive ? styles.active : undefined}
              aria-current={accountActive ? "location" : undefined} aria-label={user.role === "ADMIN" ? "Painel administrativo" : "Minha conta"}>{user.name.split(" ")[0]}</Link>
            <button className="link-button" onClick={logout}>Sair</button>
          </> : user === undefined ? null : <Link href="/login" className={pathname === "/login" || pathname === "/cadastro" ? styles.active : undefined} aria-current={pathname === "/login" ? "page" : pathname === "/cadastro" ? "location" : undefined}>Entrar</Link>}
        </div>
      </div>
    </header>
  );
}
