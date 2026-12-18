-- AlterTable
ALTER TABLE "AccountInvitation" ADD COLUMN     "targetWorkspaceId" TEXT,
ADD COLUMN     "targetWorkspaceRole" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "disabledAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "visibility" TEXT NOT NULL DEFAULT 'WORKSPACE';

-- AddForeignKey
ALTER TABLE "AccountInvitation" ADD CONSTRAINT "AccountInvitation_targetWorkspaceId_fkey" FOREIGN KEY ("targetWorkspaceId") REFERENCES "Workspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;
