-- CreateEnum
CREATE TYPE "RankCategory" AS ENUM ('liked', 'okay', 'disliked');

-- AlterTable
ALTER TABLE "Ranking" ADD COLUMN     "category" "RankCategory" NOT NULL DEFAULT 'okay';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "onboardingDone" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rankSetupPending" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "skipRankConfirmation" BOOLEAN NOT NULL DEFAULT false;


-- Accounts that existed before onboarding have already found their way around.
UPDATE "User" SET "onboardingDone" = true;
