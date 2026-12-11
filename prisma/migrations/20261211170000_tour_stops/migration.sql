-- Rep-built tours: a Tournee can now be a named, zone-less list of stops.
-- CreateEnum
CREATE TYPE "TourStopStatus" AS ENUM ('A_FAIRE', 'FAIT', 'PASSE');

-- AlterTable
ALTER TABLE "Tournee" ADD COLUMN "name" TEXT,
ALTER COLUMN "zone" DROP NOT NULL;

-- The (date, zone) uniqueness is now enforced in generateTournee.
DROP INDEX "Tournee_date_zone_key";
CREATE INDEX "Tournee_date_zone_idx" ON "Tournee"("date", "zone");

-- CreateTable
CREATE TABLE "TourStop" (
    "id" TEXT NOT NULL,
    "tourneeId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "prospectId" TEXT,
    "salonId" TEXT,
    "status" "TourStopStatus" NOT NULL DEFAULT 'A_FAIRE',
    "channel" "ActivityType",
    "outcome" TEXT,
    "note" TEXT,
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TourStop_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TourStop_tourneeId_prospectId_key" ON "TourStop"("tourneeId", "prospectId");

-- CreateIndex
CREATE UNIQUE INDEX "TourStop_tourneeId_salonId_key" ON "TourStop"("tourneeId", "salonId");

-- CreateIndex
CREATE INDEX "TourStop_tourneeId_position_idx" ON "TourStop"("tourneeId", "position");

-- AddForeignKey
ALTER TABLE "TourStop" ADD CONSTRAINT "TourStop_tourneeId_fkey" FOREIGN KEY ("tourneeId") REFERENCES "Tournee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TourStop" ADD CONSTRAINT "TourStop_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TourStop" ADD CONSTRAINT "TourStop_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "Salon"("id") ON DELETE CASCADE ON UPDATE CASCADE;
