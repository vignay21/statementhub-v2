"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import * as XLSX from "xlsx";
import {
  Landmark,
  Plus,
  Pencil,
  Trash2,
  Download,
  Loader2,
  CalendarClock,
  Scale,
  X,
  Check,
} from "lucide-react";
import { Card } from "../ui/card";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Badge } from "../ui/badge";
import { formatINR } from "@/lib/formatters/currency";
import { InvestmentHolder } from "@/types/investment";
import { LoanCategory, LoanItem } from "@/types/loan";

const LOAN_CATEGORIES: LoanCategory[] = [
  "Home Loan",
  "Business OD",
  "Mahila Mandal / SHG",
  "Vehicle Loan",
  "Personal Loan",
  "Other",
];

const BORROWERS: InvestmentHolder[] = ["JHANSI", "VIGNAY", "PRAGNAY", "RAJENDER"];

const EMPTY_LOAN_FORM: Omit<LoanItem, "id" | "updated_at"> = {
  category: "Home Loan",
  borrower: "JHANSI",
  lender: "",
  principal_outstanding: 0,
  interest_rate: 9.0,
  monthly_emi: 0,
  debit_account: "",
  notes: "",
};

interface LoansTrackerProps {
  totalInvestments: number;
}

export function LoansTracker({ totalInvestments }: LoansTrackerProps) {
  const [loans, setLoans] = useState<LoanItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_LOAN_FORM);
  const [principalInput, setPrincipalInput] = useState("");
  const [rateInput, setRateInput] = useState("9.0");
  const [emiInput, setEmiInput] = useState("");
  const [error, setError] = useState("");

  const loadLoans = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/loans", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setLoans(Array.isArray(data.loans) ? data.loans : []);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLoans();
  }, [loadLoans]);

  const openAddForm = () => {
    setEditingId(null);
    setForm(EMPTY_LOAN_FORM);
    setPrincipalInput("");
    setRateInput("9.0");
    setEmiInput("");
    setError("");
    setShowForm(true);
  };

  const openEditForm = (item: LoanItem) => {
    setEditingId(item.id);
    setForm({
      category: item.category,
      borrower: item.borrower,
      lender: item.lender,
      principal_outstanding: item.principal_outstanding,
      interest_rate: item.interest_rate,
      monthly_emi: item.monthly_emi,
      debit_account: item.debit_account,
      notes: item.notes,
    });
    setPrincipalInput(String(item.principal_outstanding));
    setRateInput(String(item.interest_rate));
    setEmiInput(String(item.monthly_emi));
    setError("");
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const principal = parseFloat(principalInput.replace(/,/g, "")) || 0;
    const rate = parseFloat(rateInput) || 0;
    const emi = parseFloat(emiInput.replace(/,/g, "")) || 0;

    if (!form.lender.trim()) {
      setError("Please enter the Bank / Lender name.");
      return;
    }
    if (principal < 0) {
      setError("Outstanding principal cannot be negative.");
      return;
    }

    setIsSaving(true);
    setError("");
    try {
      const payload = {
        ...form,
        id: editingId || undefined,
        principal_outstanding: principal,
        interest_rate: rate,
        monthly_emi: emi,
      };
      const res = await fetch("/api/loans", {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to save loan");
      }
      setLoans(data.loans || []);
      setShowForm(false);
      setEditingId(null);
    } catch (err: any) {
      setError(err.message || "Failed to save loan");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const prev = loans;
    setLoans((cur) => cur.filter((x) => x.id !== id));
    try {
      const res = await fetch(`/api/loans?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setLoans(prev);
      }
    } catch {
      setLoans(prev);
    }
  };

  const summary = useMemo(() => {
    let totalDebt = 0;
    let totalEmi = 0;
    let estAnnualInterest = 0;
    for (const l of loans) {
      totalDebt += l.principal_outstanding || 0;
      totalEmi += l.monthly_emi || 0;
      estAnnualInterest += ((l.principal_outstanding || 0) * (l.interest_rate || 0)) / 100;
    }
    const netWorth = totalInvestments - totalDebt;
    return { totalDebt, totalEmi, estAnnualInterest, netWorth };
  }, [loans, totalInvestments]);

  const exportToExcel = () => {
    if (loans.length === 0) return;
    const rows = loans.map((l) => ({
      Category: l.category,
      Borrower: l.borrower,
      "Bank / Lender": l.lender,
      "Outstanding Principal": l.principal_outstanding,
      "Interest Rate (%)": l.interest_rate,
      "Monthly EMI": l.monthly_emi,
      "Debit Account": l.debit_account,
      Notes: l.notes,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Loans & EMIs");
    XLSX.writeFile(wb, "statementhub-loans-emis.xlsx");
  };

  return (
    <div className="space-y-4 pt-4 border-t border-slate-800/80">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Landmark className="h-4 w-4 text-rose-400" />
          <h3 className="text-sm font-semibold text-slate-200">
            Loans, EMIs &amp; Net Worth ({loans.length})
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={exportToExcel}
            disabled={loans.length === 0}
            className="h-8 gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Loans</span>
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={openAddForm}
            className="h-8 gap-1.5 text-xs bg-rose-600 hover:bg-rose-500 text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Loan / OD</span>
          </Button>
        </div>
      </div>

      {/* Loan Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 border-slate-800 bg-slate-900/50 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Outstanding Debt</span>
            <Landmark className="h-4 w-4 text-rose-400" />
          </div>
          <p className="text-xl font-bold font-mono text-rose-400">
            {formatINR(summary.totalDebt, "₹ ")}
          </p>
          <p className="text-[11px] text-slate-500">
            Est. annual interest: {formatINR(summary.estAnnualInterest, "₹ ")}
          </p>
        </Card>

        <Card className="p-4 border-slate-800 bg-slate-900/50 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Monthly EMIs</span>
            <CalendarClock className="h-4 w-4 text-amber-400" />
          </div>
          <p className="text-xl font-bold font-mono text-amber-400">
            {formatINR(summary.totalEmi, "₹ ")}
          </p>
          <p className="text-[11px] text-slate-500">
            Across {loans.filter((l) => l.monthly_emi > 0).length} active EMI accounts
          </p>
        </Card>

        <Card className="p-4 border-slate-800 bg-slate-900/50 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Liquid &amp; Tracked Net Worth</span>
            <Scale className="h-4 w-4 text-emerald-400" />
          </div>
          <p
            className={`text-xl font-bold font-mono ${
              summary.netWorth >= 0 ? "text-emerald-400" : "text-amber-400"
            }`}
          >
            {formatINR(summary.netWorth, "₹ ")}
          </p>
          <p className="text-[11px] text-slate-500">
            Tracked Investments &amp; Cash − Tracked Debt
          </p>
        </Card>
      </div>

      {/* Add / Edit Loan Form */}
      {showForm && (
        <Card className="p-4 border-rose-500/40 bg-slate-900/70 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-slate-100">
              {editingId ? "Edit Loan / OD" : "Add Loan / OD"}
            </h4>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-slate-400 hover:text-slate-200 p-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Loan Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as LoanCategory })}
                className="w-full h-9 rounded-lg border border-slate-800 bg-slate-950 px-2.5 text-xs text-slate-200"
              >
                {LOAN_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Borrower</label>
              <select
                value={form.borrower}
                onChange={(e) => setForm({ ...form, borrower: e.target.value as InvestmentHolder })}
                className="w-full h-9 rounded-lg border border-slate-800 bg-slate-950 px-2.5 text-xs text-slate-200"
              >
                {BORROWERS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Bank / Lender *</label>
              <Input
                type="text"
                value={form.lender}
                onChange={(e) => setForm({ ...form, lender: e.target.value })}
                placeholder="e.g. Kotak Bank, Canara Bank"
                className="h-9 text-xs bg-slate-950 border-slate-800"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Outstanding Principal (₹)</label>
              <Input
                type="number"
                step="any"
                min="0"
                value={principalInput}
                onChange={(e) => setPrincipalInput(e.target.value)}
                placeholder="e.g. 10000000"
                className="h-9 text-xs bg-slate-950 border-slate-800 font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Interest Rate (% p.a.)</label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
                placeholder="e.g. 9.10"
                className="h-9 text-xs bg-slate-950 border-slate-800 font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Monthly EMI (₹)</label>
              <Input
                type="number"
                step="any"
                min="0"
                value={emiInput}
                onChange={(e) => setEmiInput(e.target.value)}
                placeholder="e.g. 111000"
                className="h-9 text-xs bg-slate-950 border-slate-800 font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Debit Account</label>
              <Input
                type="text"
                value={form.debit_account}
                onChange={(e) => setForm({ ...form, debit_account: e.target.value })}
                placeholder="e.g. HDFC → Kotak ...6180"
                className="h-9 text-xs bg-slate-950 border-slate-800"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Notes</label>
              <Input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="e.g. Hyderabad Property"
                className="h-9 text-xs bg-slate-950 border-slate-800"
              />
            </div>

            {error && (
              <div className="sm:col-span-2 lg:col-span-4 text-xs text-rose-400">
                {error}
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowForm(false)}
                className="h-8 text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSaving}
                className="h-8 gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                <span>{editingId ? "Update Loan" : "Save Loan"}</span>
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Loans Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/80 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/90 text-slate-400 uppercase tracking-wider font-semibold">
                <th className="py-3 px-3 whitespace-nowrap">Category</th>
                <th className="py-3 px-3 whitespace-nowrap">Borrower</th>
                <th className="py-3 px-3">Bank / Lender</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Outstanding</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Rate %</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Monthly EMI</th>
                <th className="py-3 px-3">Debit Account</th>
                <th className="py-3 px-3">Notes</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading loans...
                    </span>
                  </td>
                </tr>
              ) : loans.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No loans tracked yet. Click &quot;Add Loan / OD&quot; above to add one.
                  </td>
                </tr>
              ) : (
                loans.map((loan) => (
                  <tr key={loan.id} className="hover:bg-slate-900/40">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <Badge
                        variant="outline"
                        className="text-[10px] py-0 px-1.5 border-rose-500/30 bg-rose-500/10 text-rose-300"
                      >
                        {loan.category}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <Badge
                        variant="outline"
                        className="text-[10px] py-0 px-1.5 border-sky-500/30 bg-sky-500/10 text-sky-300"
                      >
                        {loan.borrower}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-200">
                      {loan.lender}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-400 whitespace-nowrap">
                      {loan.principal_outstanding > 0
                        ? formatINR(loan.principal_outstanding, "₹ ")
                        : "-"}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-300 whitespace-nowrap">
                      {loan.interest_rate ? `${loan.interest_rate.toFixed(2)}%` : "-"}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-amber-300 whitespace-nowrap">
                      {loan.monthly_emi > 0 ? formatINR(loan.monthly_emi, "₹ ") : "-"}
                    </td>
                    <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                      {loan.debit_account || "-"}
                    </td>
                    <td className="py-2.5 px-3 text-slate-400 max-w-[240px] truncate" title={loan.notes}>
                      {loan.notes || "-"}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => openEditForm(loan)}
                        className="p-1 rounded text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10"
                        title="Edit"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(loan.id)}
                        className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
