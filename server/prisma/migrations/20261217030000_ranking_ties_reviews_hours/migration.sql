-- AlterTable
ALTER TABLE "Ranking" ADD COLUMN     "hours" INTEGER,
ADD COLUMN     "review" TEXT,
ADD COLUMN     "tiedWithAbove" BOOLEAN NOT NULL DEFAULT false;

