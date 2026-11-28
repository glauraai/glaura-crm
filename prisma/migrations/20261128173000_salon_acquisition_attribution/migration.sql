-- CreateEnum
CREATE TYPE "AcquisitionChannel" AS ENUM ('ADS', 'ORGANIC');

-- AlterTable
ALTER TABLE "Salon" ADD COLUMN     "acquisitionChannel" "AcquisitionChannel",
ADD COLUMN     "utmSource" TEXT,
ADD COLUMN     "utmMedium" TEXT,
ADD COLUMN     "utmCampaign" TEXT,
ADD COLUMN     "adClickId" TEXT,
ADD COLUMN     "referrer" TEXT;

-- CreateIndex
CREATE INDEX "Salon_acquisitionChannel_idx" ON "Salon"("acquisitionChannel");
