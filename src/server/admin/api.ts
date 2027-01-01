import "server-only";
import { adminRoute, json, readJson } from "./http";
import { cleanupDocuments, completeDocument, deleteDocument, initiateDocument, previewDocument, resumeDocument, updateDocument } from "./documents";
import { documentDto, getDocument, listDocuments, listUsers, listDirectory } from "./repository";
import { promoteStudent } from "./users";
import { getStats } from "./stats";
import { documentId, invalid, objectBody } from "./validation";
import { enqueueIndexing, indexingMetadata } from "./indexing";

function noQuery(request: Request) {
  if (new URL(request.url).search) invalid("Cette route n'accepte pas de paramètres de recherche.");
}
async function emptyBody(request: Request) {
  noQuery(request);
  if (request.body !== null) objectBody(await readJson(request), []);
}

export const stats = (request: Request) => adminRoute(request, async ({ db }) => { noQuery(request); return json(await getStats(db)); });
export const users = (request: Request) => adminRoute(request, async ({ db }) => json(await listUsers(db, request.url)));
// La recherche par e-mail reste dans le corps JSON, hors des URL de requête.
export const directory = (request: Request) => adminRoute(request, async ({ db }) => {
  noQuery(request);
  const { page, search, filterRole } = objectBody(await readJson(request), ["page", "search","filterRole"]);
  if (!Number.isSafeInteger(page) || typeof search !== "string") invalid();
  const url = new URL(request.url);
  if (filterRole !== undefined && typeof filterRole !== "string") invalid();
  if (filterRole) url.searchParams.set("role", filterRole);
  url.searchParams.set("search", search);
  url.searchParams.set("page", String(page));
  return json(await listDirectory(db, url.href, request.signal));
});
export const promoteUser = (request: Request, id: string) => adminRoute(request, async ({ db, adminId }) => {
  await emptyBody(request);
  return json(await promoteStudent(db, adminId, id));
});
export const documents = (request: Request) => adminRoute(request, async ({ db }) => json(await listDocuments(db, request.url)));
export const create = (request: Request) => adminRoute(request, async ({ db, adminId }) => { noQuery(request); return json(await initiateDocument(db, adminId, await readJson(request)), 201); });
export const detail = (request: Request, id: string) => adminRoute(request, async ({ db }) => { noQuery(request); return json((await indexingMetadata(db, [documentDto(await getDocument(db, documentId(id)))]))[0]); });
export const update = (request: Request, id: string) => adminRoute(request, async ({ db }) => { noQuery(request); return json(await updateDocument(db, documentId(id), await readJson(request))); });
export const remove = (request: Request, id: string) => adminRoute(request, async ({ db }) => { await emptyBody(request); return json(await deleteDocument(db, documentId(id))); });
export const complete = (request: Request, id: string) => adminRoute(request, async ({ db, adminId }) => { await emptyBody(request); return json(await completeDocument(db, adminId, documentId(id))); });
export const resume = (request: Request, id: string) => adminRoute(request, async ({ db, adminId }) => { await emptyBody(request); return json(await resumeDocument(db, adminId, documentId(id))); });
export const preview = (request: Request, id: string) => adminRoute(request, async ({ db }) => { await emptyBody(request); return json(await previewDocument(db, documentId(id))); });
export const cleanup = (request: Request) => adminRoute(request, async ({ db }) => { await emptyBody(request); return json(await cleanupDocuments(db)); });

export const processDocument = (request: Request, id: string) => adminRoute(request, async ({ db, adminId }) => {
  noQuery(request);
  const body = objectBody(await readJson(request), ["force"]);
  if (body.force !== undefined && typeof body.force !== "boolean") invalid("force doit être un booléen.");
  const document = documentId(id);
  const result = await enqueueIndexing(db, adminId, document, body.force === true);
  const value = (await indexingMetadata(db, [documentDto(await getDocument(db, document))], true))[0];
  return json({ ...result, document: value }, result.outcome === "ready" ? 200 : 202);
});
