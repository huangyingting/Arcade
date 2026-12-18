-- CreateTable
CREATE TABLE "WorkspaceWebhook" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "encryptedSecret" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'json',
    "eventsJson" TEXT NOT NULL DEFAULT '["lead.created","asset.published","export.completed"]',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastStatus" INTEGER,
    "lastError" TEXT,
    "lastDeliveredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WorkspaceWebhook_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WorkspaceWebhookDelivery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "webhookId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "statusCode" INTEGER,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "payloadPreview" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WorkspaceWebhookDelivery_webhookId_fkey" FOREIGN KEY ("webhookId") REFERENCES "WorkspaceWebhook" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WorkspaceWebhookDelivery_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BackgroundJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "assetType" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "phase" TEXT NOT NULL DEFAULT 'Queued',
    "inputJson" TEXT NOT NULL DEFAULT '{}',
    "resultJson" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BackgroundJob_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BackgroundJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "createdById" TEXT,
    "kind" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MediaAsset_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "actorId" TEXT,
    "actorEmail" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CaptureToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenPrefix" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "lastUsedAt" DATETIME,
    "revokedAt" DATETIME,
    "expiresAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CaptureToken_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CaptureToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AssetComment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "assetType" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "stepId" TEXT,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "resolvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AssetComment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AssetComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Flow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shareId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "teamId" TEXT,
    "folderId" TEXT,
    "brandKitId" TEXT,
    "createdById" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Untitled Demo',
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "visibility" TEXT NOT NULL DEFAULT 'PRIVATE',
    "aspectRatio" TEXT NOT NULL DEFAULT '16:9',
    "thumbnailUrl" TEXT,
    "stepsJson" TEXT NOT NULL DEFAULT '[]',
    "designJson" TEXT NOT NULL DEFAULT '{}',
    "variablesJson" TEXT NOT NULL DEFAULT '[]',
    "translationsJson" TEXT NOT NULL DEFAULT '{}',
    "menuJson" TEXT NOT NULL DEFAULT '{"enabled":true,"items":[]}',
    "tagsJson" TEXT NOT NULL DEFAULT '[]',
    "isTemplate" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "publishedSnapshotJson" TEXT,
    "publishedAt" DATETIME,
    "shareSettingsJson" TEXT NOT NULL DEFAULT '{}',
    "viewsCount" INTEGER NOT NULL DEFAULT 0,
    "completionsCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Flow_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Flow_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Flow_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "Folder" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Flow_brandKitId_fkey" FOREIGN KEY ("brandKitId") REFERENCES "BrandKit" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Flow_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Flow" ("aspectRatio", "brandKitId", "completionsCount", "createdAt", "createdById", "description", "designJson", "folderId", "id", "menuJson", "name", "shareId", "status", "stepsJson", "tagsJson", "teamId", "thumbnailUrl", "translationsJson", "updatedAt", "variablesJson", "viewsCount", "visibility", "workspaceId") SELECT "aspectRatio", "brandKitId", "completionsCount", "createdAt", "createdById", "description", "designJson", "folderId", "id", "menuJson", "name", "shareId", "status", "stepsJson", "tagsJson", "teamId", "thumbnailUrl", "translationsJson", "updatedAt", "variablesJson", "viewsCount", "visibility", "workspaceId" FROM "Flow";
DROP TABLE "Flow";
ALTER TABLE "new_Flow" RENAME TO "Flow";
CREATE UNIQUE INDEX "Flow_shareId_key" ON "Flow"("shareId");
CREATE TABLE "new_PromptVideo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shareId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "teamId" TEXT,
    "brandKitId" TEXT,
    "createdById" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Untitled AI Video',
    "prompt" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "aspectRatio" TEXT NOT NULL DEFAULT '16:9',
    "durationSec" INTEGER NOT NULL DEFAULT 30,
    "fps" INTEGER NOT NULL DEFAULT 30,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "isTemplate" BOOLEAN NOT NULL DEFAULT false,
    "thumbnailUrl" TEXT,
    "scenesJson" TEXT NOT NULL DEFAULT '[]',
    "designSchemaJson" TEXT NOT NULL DEFAULT '{}',
    "designValuesJson" TEXT NOT NULL DEFAULT '{}',
    "timelineJson" TEXT NOT NULL DEFAULT '{}',
    "pronunciationJson" TEXT NOT NULL DEFAULT '[]',
    "translationsJson" TEXT NOT NULL DEFAULT '{}',
    "shareSettingsJson" TEXT NOT NULL DEFAULT '{}',
    "exportsJson" TEXT NOT NULL DEFAULT '[]',
    "viewsCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PromptVideo_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PromptVideo_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PromptVideo_brandKitId_fkey" FOREIGN KEY ("brandKitId") REFERENCES "BrandKit" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PromptVideo_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_PromptVideo" ("aspectRatio", "brandKitId", "createdAt", "createdById", "currentVersion", "designSchemaJson", "designValuesJson", "durationSec", "exportsJson", "fps", "id", "name", "prompt", "pronunciationJson", "scenesJson", "shareId", "sourceUrl", "status", "thumbnailUrl", "timelineJson", "updatedAt", "viewsCount", "workspaceId") SELECT "aspectRatio", "brandKitId", "createdAt", "createdById", "currentVersion", "designSchemaJson", "designValuesJson", "durationSec", "exportsJson", "fps", "id", "name", "prompt", "pronunciationJson", "scenesJson", "shareId", "sourceUrl", "status", "thumbnailUrl", "timelineJson", "updatedAt", "viewsCount", "workspaceId" FROM "PromptVideo";
DROP TABLE "PromptVideo";
ALTER TABLE "new_PromptVideo" RENAME TO "PromptVideo";
CREATE UNIQUE INDEX "PromptVideo_shareId_key" ON "PromptVideo"("shareId");
CREATE TABLE "new_VisualProject" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "brandKitId" TEXT,
    "createdById" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Visual project',
    "category" TEXT NOT NULL DEFAULT 'social_announcement',
    "prompt" TEXT NOT NULL,
    "sourceFlowId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "isTemplate" BOOLEAN NOT NULL DEFAULT false,
    "thumbnailUrl" TEXT,
    "visualsJson" TEXT NOT NULL DEFAULT '[]',
    "templatesJson" TEXT NOT NULL DEFAULT '[]',
    "exportsJson" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VisualProject_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VisualProject_brandKitId_fkey" FOREIGN KEY ("brandKitId") REFERENCES "BrandKit" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "VisualProject_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_VisualProject" ("brandKitId", "category", "createdAt", "createdById", "id", "name", "prompt", "sourceFlowId", "status", "templatesJson", "thumbnailUrl", "updatedAt", "visualsJson", "workspaceId") SELECT "brandKitId", "category", "createdAt", "createdById", "id", "name", "prompt", "sourceFlowId", "status", "templatesJson", "thumbnailUrl", "updatedAt", "visualsJson", "workspaceId" FROM "VisualProject";
DROP TABLE "VisualProject";
ALTER TABLE "new_VisualProject" RENAME TO "VisualProject";
CREATE TABLE "new_Collection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shareId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Untitled Collection',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "isTemplate" BOOLEAN NOT NULL DEFAULT false,
    "headerJson" TEXT NOT NULL DEFAULT '{}',
    "itemsJson" TEXT NOT NULL DEFAULT '[]',
    "shareSettingsJson" TEXT NOT NULL DEFAULT '{}',
    "viewsCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Collection_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Collection_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Collection" ("createdAt", "createdById", "headerJson", "id", "itemsJson", "name", "shareId", "status", "updatedAt", "viewsCount", "workspaceId") SELECT "createdAt", "createdById", "headerJson", "id", "itemsJson", "name", "shareId", "status", "updatedAt", "viewsCount", "workspaceId" FROM "Collection";
DROP TABLE "Collection";
ALTER TABLE "new_Collection" RENAME TO "Collection";
CREATE UNIQUE INDEX "Collection_shareId_key" ON "Collection"("shareId");
CREATE TABLE "new_LeadCapture" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "flowTitle" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "fullName" TEXT,
    "company" TEXT,
    "role" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "notes" TEXT NOT NULL DEFAULT '',
    "referrer" TEXT,
    "utmSource" TEXT,
    "stepsCompleted" INTEGER NOT NULL DEFAULT 1,
    "totalSteps" INTEGER NOT NULL DEFAULT 1,
    "syncedToCrm" BOOLEAN NOT NULL DEFAULT false,
    "consentAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LeadCapture_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_LeadCapture" ("company", "consentAt", "createdAt", "email", "flowId", "flowTitle", "fullName", "id", "role", "stepsCompleted", "syncedToCrm", "totalSteps", "workspaceId") SELECT "company", "consentAt", "createdAt", "email", "flowId", "flowTitle", "fullName", "id", "role", "stepsCompleted", "syncedToCrm", "totalSteps", "workspaceId" FROM "LeadCapture";
DROP TABLE "LeadCapture";
ALTER TABLE "new_LeadCapture" RENAME TO "LeadCapture";
CREATE INDEX "LeadCapture_workspaceId_createdAt_idx" ON "LeadCapture"("workspaceId", "createdAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "WorkspaceWebhook_workspaceId_enabled_idx" ON "WorkspaceWebhook"("workspaceId", "enabled");

-- CreateIndex
CREATE INDEX "WorkspaceWebhookDelivery_webhookId_createdAt_idx" ON "WorkspaceWebhookDelivery"("webhookId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkspaceWebhookDelivery_workspaceId_createdAt_idx" ON "WorkspaceWebhookDelivery"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "BackgroundJob_workspaceId_createdAt_idx" ON "BackgroundJob"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "BackgroundJob_status_createdAt_idx" ON "BackgroundJob"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_url_key" ON "MediaAsset"("url");

-- CreateIndex
CREATE INDEX "MediaAsset_workspaceId_createdAt_idx" ON "MediaAsset"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_workspaceId_createdAt_idx" ON "AuditLog"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CaptureToken_tokenHash_key" ON "CaptureToken"("tokenHash");

-- CreateIndex
CREATE INDEX "CaptureToken_workspaceId_revokedAt_idx" ON "CaptureToken"("workspaceId", "revokedAt");

-- CreateIndex
CREATE INDEX "AssetComment_workspaceId_assetType_assetId_createdAt_idx" ON "AssetComment"("workspaceId", "assetType", "assetId", "createdAt");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_workspaceId_assetType_assetId_createdAt_idx" ON "AnalyticsEvent"("workspaceId", "assetType", "assetId", "createdAt");
