"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";

export type CartLine = {
  variantId: string; productId: string; name: string; slug: string;
  priceCents: number; image: string; size: string; color: string;
  quantity: number; stock: number;
};

type CartContextType = {
  items: CartLine[];
  ready: boolean;
  add: (line: CartLine) => boolean;
  change: (variantId: string, quantity: number) => void;
  remove: (variantId: string) => void;
  clear: () => void;
  count: number;
};

const CartContext = createContext<CartContextType | null>(null);
const STORAGE_KEY = "amora-cart";

function isCartLine(value: unknown): value is CartLine {
  if (!value || typeof value !== "object") return false;
  const l = value as Partial<CartLine>;
  return typeof l.variantId === "string" && !!l.variantId &&
    typeof l.productId === "string" && typeof l.name === "string" &&
    typeof l.slug === "string" && typeof l.image === "string" &&
    typeof l.size === "string" && typeof l.color === "string" &&
    typeof l.priceCents === "number" && Number.isSafeInteger(l.priceCents) && l.priceCents >= 0 &&
    typeof l.quantity === "number" && Number.isSafeInteger(l.quantity) && l.quantity > 0 &&
    typeof l.stock === "number" && Number.isSafeInteger(l.stock) && l.stock >= 0;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const current = useRef<CartLine[]>([]);
  const loaded = useRef(false);

  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      current.current = Array.isArray(saved) ? saved.filter(isCartLine) : [];
      setItems(current.current);
    } catch {
      current.current = [];
      setItems([]);
    }
    loaded.current = true;
    setReady(true);
  }, []);

  const value = useMemo<CartContextType>(() => {
    function save(next: CartLine[]) {
      if (!loaded.current) return;
      current.current = next;
      setItems(next);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* Keep the bag in memory if storage is unavailable. */ }
    }

    return {
      items, ready,
      add(line) {
        if (!loaded.current || !isCartLine(line) || line.stock < 1) return false;
        const old = current.current;
        const previous = old.find(x => x.variantId === line.variantId);
        const quantity = (previous?.quantity || 0) + line.quantity;
        if (quantity > line.stock) return false;
        const nextLine = { ...line, quantity };
        save(previous ? old.map(x => x.variantId === line.variantId ? nextLine : x) : [...old, nextLine]);
        return true;
      },
      change(id, quantity) {
        if (!Number.isSafeInteger(quantity)) return;
        save(current.current.map(x => x.variantId === id
          ? { ...x, quantity: Math.max(1, Math.min(x.stock, quantity)) } : x));
      },
      remove(id) { save(current.current.filter(x => x.variantId !== id)); },
      clear() { save([]); },
      count: items.reduce((sum, x) => sum + x.quantity, 0),
    };
  }, [items, ready]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart deve ser usado dentro de CartProvider");
  return value;
}
