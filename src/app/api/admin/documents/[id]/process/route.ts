import { processDocument } from "@/server/admin/api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return processDocument(request, (await context.params).id);
}
