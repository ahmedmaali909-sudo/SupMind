import { resume } from "@/src/backend/admin/api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return resume(request, (await context.params).id);
}
