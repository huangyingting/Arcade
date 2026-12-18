export type AccountUser = { id: string; name: string; email: string; image: string | null; role: string };
export type AssetSummary = {
  id: string; name: string; status: string; shareId?: string; thumbnailUrl: string | null; updatedAt: string;
  viewsCount?: number; completionsCount?: number; teamId?: string | null; isTemplate?: boolean; tagsJson?: string;
};
export type WorkspaceData = {
  id: string; slug: string; name: string; role: string; planTier: string;
  monthlyCreditsQuota: number; bonusCreditsBalance: number; usedCreditsThisCycle: number;
  flows: AssetSummary[]; promptVideos: AssetSummary[]; visualProjects: AssetSummary[]; collections: AssetSummary[];
  brandKits: { id: string; name: string; sourceUrl: string; isDefault: boolean }[];
  teams: { id: string; name: string; slug: string; isPersonal?: boolean }[];
  folders?: { id: string; name: string; teamId: string | null }[];
  notifications: { id: string; isRead: boolean }[];
};
export type Capabilities = {
  ai: boolean;
  aiProvider?: string | null;
  aiModel?: string | null;
  vision?: boolean;
  speech: boolean;
  speechProvider?: string | null;
  stt?: boolean;
  sttProvider?: string | null;
  email: boolean;
  webhooks?: boolean;
  storage?: string;
  billing: boolean;
  integrations: boolean;
};
