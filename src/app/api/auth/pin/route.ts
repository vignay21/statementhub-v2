import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/client";
import { hashFinancialsPin, isValidSessionToken } from "@/lib/auth";

const PIN_META_KEY = "__meta_financials_pin";
const DEFAULT_PIN = "1234";
const PIN_CACHE_TTL_MS = 60 * 1000;

let cachedPin: { value: string; expiresAt: number } | null = null;

async function getEffectivePin(client: any): Promise<string> {
  if (cachedPin && Date.now() < cachedPin.expiresAt) {
    return cachedPin.value;
  }

  let resolved = DEFAULT_PIN;
  try {
    const { data, error } = await client
      .from("party_mappings")
      .select("party_name")
      .eq("match_key", PIN_META_KEY)
      .maybeSingle();

    if (!error && data?.party_name && data.party_name.trim()) {
      resolved = data.party_name.trim();
    }
  } catch (err) {
    console.warn("Error reading PIN from DB, using fallback:", err);
  }

  cachedPin = { value: resolved, expiresAt: Date.now() + PIN_CACHE_TTL_MS };
  return resolved;
}

// GET: Return salted SHA-256 hash of effective PIN for instant client-side verification
export async function GET(req: NextRequest) {
  try {
    const session = req.cookies.get("statementhub_session")?.value;
    if (!(await isValidSessionToken(session))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const client = getSupabaseServerClient();
    const effectivePin = client ? await getEffectivePin(client) : DEFAULT_PIN;
    const pinHash = await hashFinancialsPin(effectivePin);

    return NextResponse.json(
      { success: true, hash: pinHash },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("PIN hash prefetch error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to load PIN verification metadata" },
      { status: 500 }
    );
  }
}

// POST: Verify entered PIN against database
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const pin = (body?.pin || "").trim();

    if (!pin) {
      return NextResponse.json(
        { success: false, valid: false, error: "PIN is required" },
        { status: 400 }
      );
    }

    const client = getSupabaseServerClient();
    if (!client) {
      // Local fallback if Supabase not configured
      const isValid = pin === DEFAULT_PIN;
      return NextResponse.json({ success: true, valid: isValid });
    }

    const effectivePin = await getEffectivePin(client);
    const isValid = pin === effectivePin;

    if (!isValid) {
      return NextResponse.json(
        { success: false, valid: false, error: "Incorrect PIN" },
        { status: 401 }
      );
    }

    return NextResponse.json({ success: true, valid: true });
  } catch (err) {
    console.error("PIN verification error:", err);
    return NextResponse.json(
      { success: false, valid: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}

// PUT: Change PIN in database
export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const currentPin = (body?.currentPin || "").trim();
    const newPin = (body?.newPin || "").trim();

    if (!currentPin || !newPin) {
      return NextResponse.json(
        { success: false, error: "Both current and new PIN are required" },
        { status: 400 }
      );
    }

    if (newPin.length < 4) {
      return NextResponse.json(
        { success: false, error: "New PIN must be at least 4 digits" },
        { status: 400 }
      );
    }

    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json(
        { success: false, error: "Database not connected" },
        { status: 500 }
      );
    }

    const effectivePin = await getEffectivePin(client);
    if (currentPin !== effectivePin) {
      return NextResponse.json(
        { success: false, error: "Current PIN is incorrect" },
        { status: 400 }
      );
    }

    const { error: upsertError } = await (client as any)
      .from("party_mappings")
      .upsert({
        match_key: PIN_META_KEY,
        party_name: newPin,
        updated_at: new Date().toISOString(),
      });

    if (upsertError) {
      console.error("Failed to update PIN in DB:", upsertError);
      return NextResponse.json(
        { success: false, error: "Failed to save new PIN to database" },
        { status: 500 }
      );
    }

    // Invalidate server cache immediately after PIN change
    cachedPin = { value: newPin, expiresAt: Date.now() + PIN_CACHE_TTL_MS };

    return NextResponse.json({ success: true, message: "PIN updated successfully" });
  } catch (err) {
    console.error("PIN change error:", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
