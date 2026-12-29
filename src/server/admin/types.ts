// Contrats REST partagés : aucun secret ni import serveur dans ce fichier.
import type { IndexingSummary } from "../documents/types";
export type DocumentStatus = "pending" | "processing" | "ready" | "failed";
export type UploadState = "unverified" | "awaiting_upload" | "validating" | "uploaded" | "failed" | "deleting";
export interface AdminDocument {
  id: string;
  title: string;
  fileName: string;
  category: string | null;
  status: DocumentStatus;
  uploadState: UploadState;
  fileSize: number | null;
  expectedSize: number | null;
  uploadExpiresAt: string | null;
  uploadErrorCode: string | null;
  uploadedBy: string | null;
  createdAt: string;
  updatedAt: string;
  indexing?: IndexingSummary | null;
}
export interface AdminUser {
  id: string;
  fullName: string | null;
  avatarUrl: string | null;
  role: "student" | "admin";
  createdAt: string;
}
export interface DirectoryUser extends AdminUser { email: string | null }
export interface AdminActivity {
  start: string;
  days: { date: string; questions: number }[];
  active: number;
  previousActive: number;
  usersDelta: number;
  docsDelta: number;
  satisfaction: number | null;
}
export interface AdminInbox {
  unread: number;
  items: {
    id: number;
    kind: "registration" | "upload" | "deletion" | "completed" | "failed";
    title: string | null;
    created_at: string;
    read: boolean;
  }[];
}
export interface Pagination { page: number; pageSize: number; total: number; totalPages: number }
export interface PageResult<T> { data: T[]; pagination: Pagination }
export interface AdminStats {
  students: number;
  administrators: number;
  documents: number;
  pendingDocuments: number;
  processingDocuments: number;
  readyDocuments: number;
  failedDocuments: number;
  conversations: number;
  recentDocuments: AdminDocument[];
}
export interface UploadPlan {
  documentId: string;
  bucket: "documents";
  path: string;
  endpoint: string;
  expiresAt: string;
  maxBytes: number;
  expectedSize: number;
  fileName: string;
}
export interface UploadResult { document: AdminDocument; upload: UploadPlan }
export interface PreviewResult { url: string; expiresAt: string; expiresIn: number }
export interface CleanupResult { inspected: number; removed: number; retained: number; failed: number }
export interface ApiErrorBody { error: { code: string; message: string; retryable: boolean } }
