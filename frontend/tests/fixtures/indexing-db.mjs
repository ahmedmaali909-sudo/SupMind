import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { readFileSync } from "node:fs";

export const ADMIN = "10000000-0000-4000-8000-000000000001";
export const DOC = "40000000-0000-4000-8000-000000000004";
export const SPACE = "multilingual-e5-small-761b726-q8-mean-l2-v1";
export const WORKER = "50000000-0000-4000-8000-000000000005";
export const sqlFile = name => readFileSync(new URL(`../../../database/${name}`, import.meta.url), "utf8");
export async function indexingDatabase() {
  const db = new PGlite({ extensions: { vector } });
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA storage;
    CREATE TABLE storage.objects(id uuid PRIMARY KEY,bucket_id text NOT NULL,name text NOT NULL,version text NOT NULL);
    GRANT USAGE ON SCHEMA storage TO service_role;
    GRANT ALL ON storage.objects TO service_role;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY, raw_user_meta_data jsonb DEFAULT '{}');
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'service_role') $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon,authenticated,service_role;`);
  // PGlite fournit gen_random_uuid nativement ; seule l'installation pgcrypto non disponible est omise.
  await db.exec(sqlFile("schema.sql").replace("CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;", ""));
  for (const name of ["functions.sql", "policies.sql", "migrations/002_admin_documents.sql", "migrations/003_document_indexing.sql"]) await db.exec(sqlFile(name));
  await db.exec(`INSERT INTO auth.users(id) VALUES ('${ADMIN}'); UPDATE public.profiles SET role='admin' WHERE id='${ADMIN}';`);
  return db;
}
export async function addDocument(db, id = DOC) {
  await db.query("INSERT INTO storage.objects(id,bucket_id,name,version) VALUES($1,'documents',$2,'v1')", [id, `${ADMIN}/${id}/test.pdf`]);
  await db.query(`INSERT INTO documents(id,title,file_name,file_path,uploaded_by,upload_state,file_size,storage_object_id,storage_object_version)
    VALUES($1,'Document de test','test.pdf',$2,$3,'uploaded',1024,$4,'v1')`, [id, `${ADMIN}/${id}/test.pdf`, ADMIN, id]);
}
export async function enqueue(db, id = DOC, force = false) {
  return (await db.query("SELECT enqueue_document_indexing_job($1,$2,$3,$4) AS value", [id, ADMIN, SPACE, force])).rows[0].value;
}
export async function claim(db) { return (await db.query("SELECT claim_document_indexing_job($1) AS value", [WORKER])).rows[0].value; }
// Vecteurs de base uniquement pour les contrats PostgreSQL, jamais une simulation d'inférence réelle.
export const basis = (axis = 0) => Array.from({ length: 384 }, (_, index) => Number(index === axis));
export function chunk(id = DOC, index = 0, axis = 0) { return { document_id: id, chunk_index: index, page_number: 1, content: `Fragment local ${index}`, embedding: basis(axis) }; }
export async function finish(db, job, chunks = [chunk(job.document_id)]) {
  return (await db.query("SELECT finish_document_indexing_job($1,$2,$3::jsonb,2,100) AS value", [job.id, job.lease_token, JSON.stringify(chunks)])).rows[0].value;
}
