-- CreateEnum
CREATE TYPE "EmailCodePurpose" AS ENUM ('SIGN_IN', 'VERIFY_EMAIL');

-- AlterTable
ALTER TABLE "EmailCode" ADD COLUMN     "purpose" "EmailCodePurpose" NOT NULL DEFAULT 'SIGN_IN';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "avatarUrl" TEXT,
ADD COLUMN     "firstName" TEXT,
ADD COLUMN     "googleId" TEXT,
ADD COLUMN     "lastName" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");

