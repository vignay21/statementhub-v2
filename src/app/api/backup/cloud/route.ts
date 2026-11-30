import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/client";
import {
  BACKUPS_BUCKET,
  DEFAULT_RETENTION_DAYS,
  ensureBackupsBucket,
  runCloudBackup,
} from "@/lib/backup/snapshot";

// GET: List available cloud backups OR download a specific backup file
export async function GET(req: NextRequest) {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
    }

    const { searchParams } = new URL(req.url);
    const file = searchParams.get("file");
    const isDownload = searchParams.get("download") === "1";

    await ensureBackupsBucket(client);

    if (file) {
      // Prevent path traversal
      const safeName = file.replace(/[^a-zA-Z0-9._-]/g, "");
      if (!safeName.endsWith(".json")) {
        return NextResponse.json({ error: "Invalid backup filename" }, { status: 400 });
      }

      const { data, error } = await client.storage.from(BACKUPS_BUCKET).download(safeName);
      if (error || !data) {
        return NextResponse.json(
          { error: error?.message || "Backup file not found" },
          { status: 404 }
        );
      }

      const text = await data.text();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (isDownload) {
        headers["Content-Disposition"] = `attachment; filename=${safeName}`;
      }
      return new NextResponse(text, { headers });
    }

    const { data: files, error } = await client.storage.from(BACKUPS_BUCKET).list("", {
      limit: 30,
      sortBy: { column: "name", order: "desc" },
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const backups = (files || [])
      .filter((f) => f.name.endsWith(".json"))
      .sort((a, b) => b.name.localeCompare(a.name))
      .map((f) => ({
        name: f.name,
        size: f.metadata?.size || 0,
        updated_at: f.updated_at || f.created_at || null,
      }));

    return NextResponse.json({
      success: true,
      retentionDays: DEFAULT_RETENTION_DAYS,
      backups,
    });
  } catch (err: any) {
    console.error("API /backup/cloud GET error:", err);
    return NextResponse.json({ error: err.message || "Failed to fetch cloud backups" }, { status: 500 });
  }
}

// POST: Trigger an immediate cloud backup snapshot
export async function POST() {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
    }

    const result = await runCloudBackup(client, DEFAULT_RETENTION_DAYS);
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    console.error("API /backup/cloud POST error:", err);
    return NextResponse.json({ error: err.message || "Failed to create cloud backup" }, { status: 500 });
  }
}
