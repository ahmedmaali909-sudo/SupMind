import { NextResponse } from "next/server";
import { clearRecoveryAuthorization } from "@/lib/auth/recovery";

export async function POST() {
  await clearRecoveryAuthorization();
  return NextResponse.json({ ok: true });
}
