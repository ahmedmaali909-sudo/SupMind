"use client";

import { Upload, type HttpRequest, type PreviousUpload } from "tus-js-client";
import { createClient } from "@/lib/supabase/client";
import type { UploadPlan } from "@/src/backend/admin/types";
import { DOCUMENT_BUCKET, MAX_PDF_BYTES, TUS_CHUNK_BYTES } from "./limits";
import { validPdfSignature } from "./pdf";

export class PdfUploadError extends Error {
  constructor(public readonly code: string, message: string) { super(message); this.name = "PdfUploadError"; }
}
export async function validateLocalPdf(file: File) {
  if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf")) {
    throw new PdfUploadError("INVALID_PDF", "Choisissez un fichier PDF.");
  }
  if (file.size < 16 || file.size > MAX_PDF_BYTES) throw new PdfUploadError("FILE_TOO_LARGE", "Le PDF doit faire au maximum 20 Mio.");
  const [head, tail] = await Promise.all([file.slice(0, 1024).arrayBuffer(), file.slice(Math.max(0, file.size - 1024)).arrayBuffer()]);
  if (!validPdfSignature(new Uint8Array(head), new Uint8Array(tail))) throw new PdfUploadError("INVALID_PDF", "La signature du PDF est invalide.");
}
function trustedEndpoint(plan: UploadPlan): URL {
  const base = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  const allowed = new Set([base.origin]);
  if (/^[a-z0-9]+\.supabase\.co$/i.test(base.hostname)) {
    const direct = new URL(base); direct.hostname = base.hostname.replace(".supabase.co", ".storage.supabase.co"); allowed.add(direct.origin);
  }
  const endpoint = new URL(plan.endpoint);
  const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  if (!allowed.has(endpoint.origin) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash
    || !Number.isFinite(Date.parse(plan.expiresAt))
    || endpoint.pathname !== "/storage/v1/upload/resumable" || plan.bucket !== DOCUMENT_BUCKET
    || !new RegExp(`^admin-uploads/${uuid}/${uuid}\\.pdf$`, "i").test(plan.path)
    || plan.path.split("/")[1] !== plan.documentId) throw new PdfUploadError("INVALID_PLAN", "Le plan d'envoi est invalide.");
  return endpoint;
}
export function startPdfUpload(file: File, plan: UploadPlan, adminId: string, onProgress: (sent: number, total: number) => void) {
  let upload: Upload | undefined;
  let cancelled = false;
  let rejectCompletion: (reason: PdfUploadError) => void = () => {};
  const completion = new Promise<void>((resolve, reject) => {
    rejectCompletion = reject;
    void (async () => {
      const endpoint = trustedEndpoint(plan);
      if (file.size !== plan.expectedSize || file.name.trim().normalize("NFC") !== plan.fileName || plan.maxBytes !== MAX_PDF_BYTES) {
        throw new PdfUploadError("FILE_MISMATCH", "Sélectionnez le fichier annoncé lors de la création du transfert.");
      }
      await validateLocalPdf(file);
      const supabase = createClient();
      function allowedUploadUrl(value: string) {
        try {
          const url = new URL(value);
          return url.origin === endpoint.origin && !url.username && !url.password && !url.search && !url.hash
            && (url.pathname === endpoint.pathname || url.pathname.startsWith(`${endpoint.pathname}/`));
        } catch { return false; }
      }
      async function authorize(request: HttpRequest) {
        if (cancelled) throw new PdfUploadError("UPLOAD_CANCELLED", "Envoi arrêté.");
        if (Date.parse(plan.expiresAt) <= Date.now()) throw new PdfUploadError("UPLOAD_EXPIRED", "L'autorisation d'envoi a expiré.");
        // Ne jamais transmettre un JWT à une URL modifiée dans le cache de reprise.
        if (!allowedUploadUrl(request.getURL())) throw new PdfUploadError("INVALID_PLAN", "Adresse d'envoi non autorisée.");
        const { data, error } = await supabase.auth.getSession();
        if (cancelled) throw new PdfUploadError("UPLOAD_CANCELLED", "Envoi arrêté.");
        if (error || !data.session || data.session.user.id !== adminId) throw new PdfUploadError("SESSION_CHANGED", "La session a changé. Reconnectez-vous.");
        if (Date.parse(plan.expiresAt) <= Date.now()) throw new PdfUploadError("UPLOAD_EXPIRED", "L'autorisation d'envoi a expiré.");
        request.setHeader("Authorization", `Bearer ${data.session.access_token}`);
        request.setHeader("apikey", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
      }
      upload = new Upload(file, {
        endpoint: endpoint.toString(), chunkSize: TUS_CHUNK_BYTES,
        retryDelays: [0, 1000, 3000, 5000, 10000],
        headers: { "x-upsert": "false" }, uploadDataDuringCreation: true, removeFingerprintOnSuccess: true,
        fingerprint: async () => `supmind:${adminId}:${plan.documentId}:${file.size}:${file.lastModified}`,
        metadata: { bucketName: DOCUMENT_BUCKET, objectName: plan.path, contentType: "application/pdf", cacheControl: "0" },
        onBeforeRequest: authorize,
        onShouldRetry(error) {
          const status = error.originalResponse?.getStatus() ?? 0;
          return !cancelled && Date.parse(plan.expiresAt) > Date.now() && (status === 0 || status === 429 || status >= 500);
        },
        onProgress: (sent, total) => { if (!cancelled) onProgress(sent, total); },
        onSuccess: () => { if (!cancelled) resolve(); },
        onError(error) {
          const status = "originalResponse" in error ? error.originalResponse?.getStatus() ?? 0 : 0;
          const code = status === 409 ? "UPLOAD_CONFLICT" : status === 413 ? "FILE_TOO_LARGE" : status === 429 ? "RATE_LIMITED" : "UPLOAD_FAILED";
          reject(new PdfUploadError(code, status === 409 ? "Le chemin existe déjà. Essayez de vérifier le transfert depuis la liste."
            : status === 429 ? "Trop de demandes. Réessayez plus tard." : "L'envoi a échoué. Vous pouvez reprendre le transfert depuis la liste."));
        },
      });
      const previous = await upload.findPreviousUploads().catch(() => [] as PreviousUpload[]);
      const resumable = previous.find(item => item.uploadUrl && allowedUploadUrl(item.uploadUrl)
        && item.metadata?.objectName === plan.path && item.metadata?.bucketName === DOCUMENT_BUCKET);
      if (resumable) upload.resumeFromPreviousUpload(resumable);
      if (!cancelled) upload.start();
    })().catch(error => reject(error instanceof PdfUploadError ? error : new PdfUploadError("UPLOAD_FAILED", "L'envoi ne peut pas démarrer. Réessayez.")));
  });
  return {
    completion,
    async cancel() {
      cancelled = true;
      rejectCompletion(new PdfUploadError("UPLOAD_CANCELLED", "Envoi arrêté. Le transfert incomplet peut être repris ou supprimé depuis la liste."));
      // Arrêt local même si le serveur ne permet plus de terminer la ressource TUS.
      await upload?.abort(true).catch(() => undefined);
    },
  };
}
