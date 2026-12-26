-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN "grossWeightGrams" INTEGER;
ALTER TABLE "ProductVariant" ADD COLUMN "netWeightGrams" INTEGER;
ALTER TABLE "ProductVariant" ADD COLUMN "packageHeightCm" INTEGER;
ALTER TABLE "ProductVariant" ADD COLUMN "packageLengthCm" INTEGER;
ALTER TABLE "ProductVariant" ADD COLUMN "packageWidthCm" INTEGER;
ALTER TABLE "ProductVariant" ADD COLUMN "priceOverrideCents" INTEGER;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ProductManagement" (
    "productId" TEXT NOT NULL PRIMARY KEY,
    "purchaseCostCents" INTEGER NOT NULL,
    "extraCostCents" INTEGER NOT NULL DEFAULT 0,
    "commissionBps" INTEGER NOT NULL,
    "supplierName" TEXT NOT NULL DEFAULT '',
    "manufacturerRef" TEXT NOT NULL DEFAULT '',
    "collection" TEXT NOT NULL DEFAULT '',
    "subcategoryName" TEXT NOT NULL DEFAULT '',
    "netWeightGrams" INTEGER,
    "packagingType" TEXT NOT NULL DEFAULT '',
    "fiscalInfo" TEXT NOT NULL DEFAULT '',
    "minStock" INTEGER NOT NULL DEFAULT 0,
    "ncm" TEXT NOT NULL DEFAULT '',
    "cest" TEXT NOT NULL DEFAULT '',
    "availablePhysical" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "ProductManagement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ProductManagement" ("availablePhysical", "cest", "collection", "commissionBps", "extraCostCents", "manufacturerRef", "minStock", "ncm", "productId", "purchaseCostCents", "supplierName") SELECT "availablePhysical", "cest", "collection", "commissionBps", "extraCostCents", "manufacturerRef", "minStock", "ncm", "productId", "purchaseCostCents", "supplierName" FROM "ProductManagement";
DROP TABLE "ProductManagement";
ALTER TABLE "new_ProductManagement" RENAME TO "ProductManagement";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
