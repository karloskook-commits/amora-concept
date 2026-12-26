-- CreateTable
CREATE TABLE "Brand" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "nextNumber" INTEGER NOT NULL DEFAULT 1
);

-- CreateTable
CREATE TABLE "SkuReservation" (
    "code" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT NOT NULL
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Product" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "brandId" TEXT,
    "gender" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "promoCents" INTEGER,
    "saleCents" INTEGER NOT NULL,
    "sku" TEXT NOT NULL,
    "fabric" TEXT NOT NULL DEFAULT '',
    "care" TEXT NOT NULL DEFAULT '',
    "extraInfo" TEXT NOT NULL DEFAULT '',
    "sizeGuide" TEXT NOT NULL DEFAULT '',
    "weightGrams" INTEGER NOT NULL DEFAULT 300,
    "heightCm" INTEGER NOT NULL DEFAULT 4,
    "widthCm" INTEGER NOT NULL DEFAULT 25,
    "lengthCm" INTEGER NOT NULL DEFAULT 30,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "isNew" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Product_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Product" ("active", "care", "categoryId", "createdAt", "description", "extraInfo", "fabric", "featured", "gender", "heightCm", "id", "isNew", "lengthCm", "name", "priceCents", "promoCents", "saleCents", "sizeGuide", "sku", "slug", "updatedAt", "weightGrams", "widthCm") SELECT "active", "care", "categoryId", "createdAt", "description", "extraInfo", "fabric", "featured", "gender", "heightCm", "id", "isNew", "lengthCm", "name", "priceCents", "promoCents", "saleCents", "sizeGuide", "sku", "slug", "updatedAt", "weightGrams", "widthCm" FROM "Product";
DROP TABLE "Product";
ALTER TABLE "new_Product" RENAME TO "Product";
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");
CREATE UNIQUE INDEX "Product_sku_key" ON "Product"("sku");
CREATE INDEX "Product_brandId_idx" ON "Product"("brandId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "Brand_normalizedName_key" ON "Brand"("normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "Brand_prefix_key" ON "Brand"("prefix");

-- CreateIndex
CREATE INDEX "SkuReservation_productId_idx" ON "SkuReservation"("productId");
