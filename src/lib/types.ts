export type PublicVariant = {
  id: string;
  sku: string;
  size: string;
  color: string;
  colorHex: string;
  stock: number;
};

export type PublicProduct = {
  id: string;
  name: string;
  slug: string;
  description: string;
  priceCents: number;
  promoCents: number | null;
  saleCents: number;
  gender: string;
  sku: string;
  fabric: string;
  care: string;
  extraInfo: string;
  sizeGuide: string;
  featured: boolean;
  isNew: boolean;
  available: boolean;
  createdAt: string;
  category: { name: string; slug: string };
  images: { id: string; url: string; alt: string }[];
  variants: PublicVariant[];
};

export type CartLine = {
  id: string;
  quantity: number;
  unitCents: number;
  lineCents: number;
  available: boolean;
  issue: string | null;
  variant: PublicVariant;
  product: {
    id: string;
    name: string;
    slug: string;
    image: string | null;
    priceCents: number;
    promoCents: number | null;
  };
};

export type CartView = {
  items: CartLine[];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  couponCode: string | null;
  couponLabel: string | null;
  issues: string[];
  signature: string;
};

export type ShippingQuoteView = {
  id: string;
  provider: string;
  serviceName: string;
  priceCents: number;
  minDays: number;
  maxDays: number;
  zipCode: string;
};

export type PublicUser = {
  id: string;
  name: string;
  email: string;
  phone: string;
  cpf: string | null;
  role: string;
};
