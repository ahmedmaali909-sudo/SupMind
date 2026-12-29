import { create, documents } from "@/src/backend/admin/api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = documents;
export const POST = create;
