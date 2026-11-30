-- CreateTable
CREATE TABLE "SalonView" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalonView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalonView_userId_viewedAt_idx" ON "SalonView"("userId", "viewedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SalonView_userId_salonId_key" ON "SalonView"("userId", "salonId");

-- AddForeignKey
ALTER TABLE "SalonView" ADD CONSTRAINT "SalonView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalonView" ADD CONSTRAINT "SalonView_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "Salon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

