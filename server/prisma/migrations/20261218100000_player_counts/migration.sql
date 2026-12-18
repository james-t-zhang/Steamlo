-- CreateTable
CREATE TABLE "PlayerCount" (
    "appId" INTEGER NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL,
    "players" INTEGER NOT NULL,

    CONSTRAINT "PlayerCount_pkey" PRIMARY KEY ("appId","takenAt")
);

-- CreateIndex
CREATE INDEX "PlayerCount_takenAt_idx" ON "PlayerCount"("takenAt");

