import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/client";
import { buildFullBackupSnapshot, formatBackupFilename } from "@/lib/backup/snapshot";

export async function GET() {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
    }

    const backup = await buildFullBackupSnapshot(client);

    return new NextResponse(JSON.stringify(backup, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename=${formatBackupFilename()}`,
      },
    });
  } catch (err: any) {
    console.error("API /backup/export error:", err);
    return NextResponse.json({ error: err.message || "Failed to export backup" }, { status: 500 });
  }
}
