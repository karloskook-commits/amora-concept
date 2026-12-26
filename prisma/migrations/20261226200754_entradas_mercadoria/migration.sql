-- CreateTable
CREATE TABLE "GoodsReceipt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "documentIdentity" TEXT NOT NULL,
    "accessKey" TEXT,
    "docType" TEXT NOT NULL,
    "docNumber" TEXT NOT NULL,
    "series" TEXT NOT NULL DEFAULT '',
    "supplierName" TEXT NOT NULL,
    "supplierDocument" TEXT NOT NULL DEFAULT '',
    "purchaseDate" TEXT NOT NULL,
    "receivedDate" TEXT NOT NULL,
    "discountCents" INTEGER NOT NULL,
    "freightCents" INTEGER NOT NULL,
    "packagingCents" INTEGER NOT NULL,
    "otherCents" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "paymentTerms" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "xml" TEXT,
    "pdfBase64" TEXT,
    "hasXml" BOOLEAN NOT NULL DEFAULT false,
    "hasPdf" BOOLEAN NOT NULL DEFAULT false,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "GoodsReceiptItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "receiptId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCostCents" INTEGER NOT NULL,
    "grossCents" INTEGER NOT NULL,
    "allocatedCents" INTEGER NOT NULL,
    "costTotalCents" INTEGER NOT NULL,
    "stockBefore" INTEGER NOT NULL,
    "stockAfter" INTEGER NOT NULL,
    "averageCostCents" INTEGER NOT NULL,
    CONSTRAINT "GoodsReceiptItem_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "GoodsReceipt" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "GoodsReceiptItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VariantStockCost" (
    "variantId" TEXT NOT NULL PRIMARY KEY,
    "averageCostCents" INTEGER NOT NULL,
    CONSTRAINT "VariantStockCost_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GoodsReceiptPayable" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "receiptId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "dueDate" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDENTE',
    CONSTRAINT "GoodsReceiptPayable_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "GoodsReceipt" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "GoodsReceipt_documentIdentity_key" ON "GoodsReceipt"("documentIdentity");

-- CreateIndex
CREATE UNIQUE INDEX "GoodsReceipt_accessKey_key" ON "GoodsReceipt"("accessKey");

-- CreateIndex
CREATE INDEX "GoodsReceipt_receivedDate_idx" ON "GoodsReceipt"("receivedDate");

-- CreateIndex
CREATE INDEX "GoodsReceiptItem_variantId_idx" ON "GoodsReceiptItem"("variantId");

-- CreateIndex
CREATE INDEX "GoodsReceiptItem_receiptId_idx" ON "GoodsReceiptItem"("receiptId");

-- CreateIndex
CREATE UNIQUE INDEX "GoodsReceiptPayable_receiptId_number_key" ON "GoodsReceiptPayable"("receiptId", "number");
