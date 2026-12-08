import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/client";
import { fetchInvestmentsFromDB, saveInvestmentsInDB } from "@/lib/supabase/investments";
import { InvestmentItem } from "@/types/investment";

export async function GET() {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ investments: [] });
    }
    const investments = await fetchInvestmentsFromDB(client);
    return NextResponse.json({ investments });
  } catch (err: any) {
    console.error("API /investments GET error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to load investments" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
    }

    const body = await req.json();
    const amount = Number(body?.amount);
    if (!body?.institution?.trim() || isNaN(amount) || amount <= 0) {
      return NextResponse.json(
        { error: "Valid institution and positive amount are required." },
        { status: 400 }
      );
    }

    const existing = await fetchInvestmentsFromDB(client);
    const newItem: InvestmentItem = {
      id: body.id || `inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      category: body.category || "FD",
      holder: body.holder || "JHANSI",
      institution: String(body.institution).trim(),
      amount,
      interest_rate: Number(body.interest_rate) || 0,
      start_date: String(body.start_date || "").trim(),
      maturity_date: String(body.maturity_date || "").trim(),
      notes: String(body.notes || "").trim(),
      updated_at: new Date().toISOString(),
    };

    const next = [newItem, ...existing];
    const ok = await saveInvestmentsInDB(client, next);
    if (!ok) {
      return NextResponse.json({ error: "Failed to save investment" }, { status: 500 });
    }

    return NextResponse.json({ success: true, item: newItem, investments: next });
  } catch (err: any) {
    console.error("API /investments POST error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to create investment" },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
    }

    const body = await req.json();
    const id = String(body?.id || "").trim();
    const amount = Number(body?.amount);
    if (!id || !body?.institution?.trim() || isNaN(amount) || amount <= 0) {
      return NextResponse.json(
        { error: "Valid id, institution, and positive amount are required." },
        { status: 400 }
      );
    }

    const existing = await fetchInvestmentsFromDB(client);
    const idx = existing.findIndex((item) => item.id === id);
    if (idx === -1) {
      return NextResponse.json({ error: "Investment not found" }, { status: 404 });
    }

    const updatedItem: InvestmentItem = {
      ...existing[idx],
      category: body.category || existing[idx].category,
      holder: body.holder || existing[idx].holder,
      institution: String(body.institution).trim(),
      amount,
      interest_rate: Number(body.interest_rate) || 0,
      start_date: String(body.start_date || "").trim(),
      maturity_date: String(body.maturity_date || "").trim(),
      notes: String(body.notes || "").trim(),
      updated_at: new Date().toISOString(),
    };

    const next = [...existing];
    next[idx] = updatedItem;

    const ok = await saveInvestmentsInDB(client, next);
    if (!ok) {
      return NextResponse.json({ error: "Failed to update investment" }, { status: 500 });
    }

    return NextResponse.json({ success: true, item: updatedItem, investments: next });
  } catch (err: any) {
    console.error("API /investments PUT error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to update investment" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
    }

    const id = req.nextUrl.searchParams.get("id")?.trim();
    if (!id) {
      return NextResponse.json({ error: "Investment id is required" }, { status: 400 });
    }

    const existing = await fetchInvestmentsFromDB(client);
    const next = existing.filter((item) => item.id !== id);
    const ok = await saveInvestmentsInDB(client, next);
    if (!ok) {
      return NextResponse.json({ error: "Failed to delete investment" }, { status: 500 });
    }

    return NextResponse.json({ success: true, deleted: id, investments: next });
  } catch (err: any) {
    console.error("API /investments DELETE error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to delete investment" },
      { status: 500 }
    );
  }
}
