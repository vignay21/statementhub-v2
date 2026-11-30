import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/client";
import { runCloudBackup, DEFAULT_RETENTION_DAYS } from "@/lib/backup/snapshot";

export async function GET(req: NextRequest) {
  try {
    // Optional CRON_SECRET verification when configured in Vercel
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret) {
      const authHeader = req.headers.get("authorization");
      if (authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
      }
    }

    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json(
        { status: "error", message: "Supabase client not configured" },
        { status: 503 }
      );
    }

    const result = await runCloudBackup(client, DEFAULT_RETENTION_DAYS);

    return NextResponse.json({
      status: "ok",
      message: "Daily cloud backup completed",
      timestamp: new Date().toISOString(),
      ...result,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to run daily backup";
    console.error("API /cron/backup error:", err);
    return NextResponse.json({ status: "error", error: message }, { status: 500 });
  }
}
