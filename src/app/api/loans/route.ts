import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/client";
import { fetchLoansFromDB, saveLoansInDB } from "@/lib/supabase/loans";
import { LoanItem } from "@/types/loan";

export async function GET() {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ loans: [] });
    }
    const loans = await fetchLoansFromDB(client);
    return NextResponse.json({ loans });
  } catch (err: any) {
    console.error("API /loans GET error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to load loans" },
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
    const principal = Number(body?.principal_outstanding);
    if (!body?.lender?.trim() || isNaN(principal) || principal < 0) {
      return NextResponse.json(
        { error: "Valid lender name and non-negative principal are required." },
        { status: 400 }
      );
    }

    const existing = await fetchLoansFromDB(client);
    const newItem: LoanItem = {
      id: body.id || `loan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      category: body.category || "Home Loan",
      borrower: body.borrower || "JHANSI",
      lender: String(body.lender).trim(),
      principal_outstanding: principal,
      interest_rate: Number(body.interest_rate) || 0,
      monthly_emi: Number(body.monthly_emi) || 0,
      debit_account: String(body.debit_account || "").trim(),
      notes: String(body.notes || "").trim(),
      updated_at: new Date().toISOString(),
    };

    const next = [newItem, ...existing];
    const ok = await saveLoansInDB(client, next);
    if (!ok) {
      return NextResponse.json({ error: "Failed to save loan" }, { status: 500 });
    }

    return NextResponse.json({ success: true, item: newItem, loans: next });
  } catch (err: any) {
    console.error("API /loans POST error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to create loan" },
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
    const principal = Number(body?.principal_outstanding);
    if (!id || !body?.lender?.trim() || isNaN(principal) || principal < 0) {
      return NextResponse.json(
        { error: "Valid id, lender, and non-negative principal are required." },
        { status: 400 }
      );
    }

    const existing = await fetchLoansFromDB(client);
    const idx = existing.findIndex((item) => item.id === id);
    if (idx === -1) {
      return NextResponse.json({ error: "Loan not found" }, { status: 404 });
    }

    const updatedItem: LoanItem = {
      ...existing[idx],
      category: body.category || existing[idx].category,
      borrower: body.borrower || existing[idx].borrower,
      lender: String(body.lender).trim(),
      principal_outstanding: principal,
      interest_rate: Number(body.interest_rate) || 0,
      monthly_emi: Number(body.monthly_emi) || 0,
      debit_account: String(body.debit_account || "").trim(),
      notes: String(body.notes || "").trim(),
      updated_at: new Date().toISOString(),
    };

    const next = [...existing];
    next[idx] = updatedItem;

    const ok = await saveLoansInDB(client, next);
    if (!ok) {
      return NextResponse.json({ error: "Failed to update loan" }, { status: 500 });
    }

    return NextResponse.json({ success: true, item: updatedItem, loans: next });
  } catch (err: any) {
    console.error("API /loans PUT error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to update loan" },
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
      return NextResponse.json({ error: "Loan id is required" }, { status: 400 });
    }

    const existing = await fetchLoansFromDB(client);
    const next = existing.filter((item) => item.id !== id);
    const ok = await saveLoansInDB(client, next);
    if (!ok) {
      return NextResponse.json({ error: "Failed to delete loan" }, { status: 500 });
    }

    return NextResponse.json({ success: true, deleted: id, loans: next });
  } catch (err: any) {
    console.error("API /loans DELETE error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to delete loan" },
      { status: 500 }
    );
  }
}
