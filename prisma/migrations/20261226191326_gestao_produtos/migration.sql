/*
  Warnings:

  - A unique constraint covering the columns `[barcode]` on the table `ProductVariant` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN "barcode" TEXT;

-- CreateTable
CREATE TABLE "ProductManagement" (
    "productId" TEXT NOT NULL PRIMARY KEY,
    "purchaseCostCents" INTEGER NOT NULL,
    "extraCostCents" INTEGER NOT NULL DEFAULT 0,
    "commissionBps" INTEGER NOT NULL,
    "supplierName" TEXT NOT NULL DEFAULT '',
    "manufacturerRef" TEXT NOT NULL DEFAULT '',
    "collection" TEXT NOT NULL DEFAULT '',
    "minStock" INTEGER NOT NULL DEFAULT 0,
    "ncm" TEXT NOT NULL DEFAULT '',
    "cest" TEXT NOT NULL DEFAULT '',
    "availablePhysical" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "ProductManagement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_barcode_key" ON "ProductVariant"("barcode");
