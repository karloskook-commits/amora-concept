import type { Metadata } from "next";
import "./globals.css";
import Header from "@/components/Header";
import { SessionProvider } from "@/components/SessionProvider";
import { CartProvider } from "@/components/CartProvider";
import Link from "next/link";
export const metadata: Metadata = { title: "Amora Concept | Você, em todas as suas versões", description: "Scrubs e moda fitness para acompanhar você em todos os momentos." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="pt-BR"><body><SessionProvider><CartProvider><Header/><main>{children}</main><footer className="footer"><div><div className="brand footer-brand"><span>Amora</span><small>CONCEPT</small></div><p>Você, em todas as suas versões.</p></div><div className="footer-links"><Link href="/sobre">Sobre a marca</Link><Link href="/trocas">Trocas e devoluções</Link><Link href="/privacidade">Privacidade</Link><Link href="/contato">Contato</Link></div><small>© {new Date().getFullYear()} Amora Concept. Todos os direitos reservados.</small></footer></CartProvider></SessionProvider></body></html>; }
