
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { label: "Visão geral", href: "/admin" },
  { label: "Produtos", href: "/admin/produtos" },
  { label: "Pedidos", href: "/admin/pedidos" },
];

export default function AdminNav() {
  const pathname = usePathname();

  const current = items.find((item) =>
    item.href === "/admin"
      ? pathname === "/admin"
      : pathname === item.href ||
        pathname.startsWith(item.href + "/")
  );

  return (
    <div className="admin-navigation">
      <span className="eyebrow">ÁREA RESTRITA</span>

      <nav
        className="admin-breadcrumb"
        aria-label="Localização atual"
      >
        <Link href="/admin">Administração</Link>
        <span aria-hidden="true">›</span>
        <span>{current?.label || "Administração"}</span>
      </nav>

      <nav
        className="admin-tabs"
        aria-label="Menu administrativo"
      >
        {items.map((item) => {
          const active = current?.href === item.href;

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`admin-tab ${active ? "active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

