"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import * as XLSX from "xlsx";
import {
  PiggyBank,
  Plus,
  Pencil,
  Trash2,
  Download,
  Loader2,
  Users,
  CalendarClock,
  TrendingUp,
  X,
  Check,
} from "lucide-react";
import { Card } from "../ui/card";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Badge } from "../ui/badge";
import { formatINR } from "@/lib/formatters/currency";
import {
  InvestmentCategory,
  InvestmentHolder,
  InvestmentItem,
} from "@/types/investment";

const CATEGORIES: InvestmentCategory[] = [
  "FD",
  "Sweep FD",
  "RD",
  "Arbitrage Fund",
  "Mutual Fund",
  "PPF",
  "Other",
];

const HOLDERS: InvestmentHolder[] = ["Self", "Son 1", "Son 2"];

function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return "-";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

function daysUntil(isoDate: string): number | null {
  if (!isoDate) return null;
  const ms = Date.parse(isoDate);
  if (Number.isNaN(ms)) return null;
  const now = new Date();
  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.ceil((ms - todayMs) / 86_400_000);
}

const EMPTY_FORM: Omit<InvestmentItem, "id" | "updated_at"> = {
  category: "FD",
  holder: "Self",
  institution: "",
  amount: 0,
  interest_rate: 7.0,
  start_date: "",
  maturity_date: "",
  notes: "",
};

export function InvestmentsTracker() {
  const [items, setItems] = useState<InvestmentItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [amountInput, setAmountInput] = useState("");
  const [rateInput, setRateInput] = useState("7.0");
  const [holderFilter, setHolderFilter] = useState<"All" | InvestmentHolder>("All");
  const [categoryFilter, setCategoryFilter] = useState<"All" | InvestmentCategory>("All");
  const [error, setError] = useState("");

  const loadInvestments = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/investments", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setItems(Array.isArray(data.investments) ? data.investments : []);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInvestments();
  }, [loadInvestments]);

  const openAddForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setAmountInput("");
    setRateInput("7.0");
    setError("");
    setShowForm(true);
  };

  const openEditForm = (item: InvestmentItem) => {
    setEditingId(item.id);
    setForm({
      category: item.category,
      holder: item.holder,
      institution: item.institution,
      amount: item.amount,
      interest_rate: item.interest_rate,
      start_date: item.start_date,
      maturity_date: item.maturity_date,
      notes: item.notes,
    });
    setAmountInput(String(item.amount));
    setRateInput(String(item.interest_rate));
    setError("");
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amountInput.replace(/,/g, ""));
    const rate = parseFloat(rateInput) || 0;
    if (!form.institution.trim()) {
      setError("Please enter the Bank / Platform name.");
      return;
    }
    if (isNaN(amt) || amt <= 0) {
      setError("Please enter a valid positive amount.");
      return;
    }

    setIsSaving(true);
    setError("");
    try {
      const payload = {
        ...form,
        id: editingId || undefined,
        amount: amt,
        interest_rate: rate,
      };
      const res = await fetch("/api/investments", {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to save investment");
      }
      setItems(data.investments || []);
      setShowForm(false);
      setEditingId(null);
    } catch (err: any) {
      setError(err.message || "Failed to save investment");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const prev = items;
    setItems((cur) => cur.filter((x) => x.id !== id));
    try {
      const res = await fetch(`/api/investments?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setItems(prev);
      }
    } catch {
      setItems(prev);
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (holderFilter !== "All" && item.holder !== holderFilter) return false;
      if (categoryFilter !== "All" && item.category !== categoryFilter) return false;
      return true;
    });
  }, [items, holderFilter, categoryFilter]);

  const summary = useMemo(() => {
    let total = 0;
    let estAnnualInterest = 0;
    let maturingSoonAmount = 0;
    let maturingSoonCount = 0;
    const byHolder: Record<InvestmentHolder, number> = { Self: 0, "Son 1": 0, "Son 2": 0 };
    const interestByHolder: Record<InvestmentHolder, number> = { Self: 0, "Son 1": 0, "Son 2": 0 };

    for (const item of filteredItems) {
      total += item.amount || 0;
      const annualInt = ((item.amount || 0) * (item.interest_rate || 0)) / 100;
      estAnnualInterest += annualInt;
      if (byHolder[item.holder] !== undefined) {
        byHolder[item.holder] += item.amount || 0;
        interestByHolder[item.holder] += annualInt;
      }
      const d = daysUntil(item.maturity_date);
      if (d !== null && d >= 0 && d <= 90) {
        maturingSoonCount++;
        maturingSoonAmount += item.amount || 0;
      }
    }

    return {
      total,
      estAnnualInterest,
      maturingSoonAmount,
      maturingSoonCount,
      byHolder,
      interestByHolder,
    };
  }, [filteredItems]);

  const exportToExcel = () => {
    if (filteredItems.length === 0) return;
    const rows = filteredItems.map((i) => ({
      Category: i.category,
      Holder: i.holder,
      "Bank / Platform": i.institution,
      Amount: i.amount,
      "Rate (%)": i.interest_rate,
      "Est. Annual Return": Math.round(((i.amount || 0) * (i.interest_rate || 0)) / 100),
      "Start Date": formatDisplayDate(i.start_date),
      "Maturity Date": formatDisplayDate(i.maturity_date),
      "Notes / Purpose": i.notes,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Investments & FDs");
    XLSX.writeFile(wb, "statementhub-investments-fds.xlsx");
  };

  return (
    <div className="space-y-4">
      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 border-slate-800 bg-slate-900/50 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Portfolio ({filteredItems.length})</span>
            <PiggyBank className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="text-xl font-bold font-mono text-emerald-400">
            {formatINR(summary.total, "₹ ")}
          </p>
          <p className="text-[11px] text-slate-500">
            Across FDs, MFs, PPF &amp; RDs
          </p>
        </Card>

        <Card className="p-4 border-slate-800 bg-slate-900/50 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Split by Holder</span>
            <Users className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="text-xs font-mono space-y-0.5 pt-0.5">
            <div className="flex justify-between">
              <span className="text-slate-400">Self:</span>
              <span className="text-slate-100 font-semibold">{formatINR(summary.byHolder.Self, "₹ ")}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Son 1:</span>
              <span className="text-slate-100 font-semibold">{formatINR(summary.byHolder["Son 1"], "₹ ")}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Son 2:</span>
              <span className="text-slate-100 font-semibold">{formatINR(summary.byHolder["Son 2"], "₹ ")}</span>
            </div>
          </div>
        </Card>

        <Card className="p-4 border-slate-800 bg-slate-900/50 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Est. Annual Interest / Return</span>
            <TrendingUp className="h-4 w-4 text-sky-400" />
          </div>
          <p className="text-xl font-bold font-mono text-sky-400">
            {formatINR(summary.estAnnualInterest, "₹ ")}
          </p>
          <p className="text-[11px] text-slate-500">
            Self: {formatINR(summary.interestByHolder.Self, "₹ ")} | Sons:{" "}
            {formatINR(summary.interestByHolder["Son 1"] + summary.interestByHolder["Son 2"], "₹ ")}
          </p>
        </Card>

        <Card className="p-4 border-slate-800 bg-slate-900/50 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Maturing Within 90 Days</span>
            <CalendarClock className="h-4 w-4 text-amber-400" />
          </div>
          <p className="text-xl font-bold font-mono text-amber-400">
            {formatINR(summary.maturingSoonAmount, "₹ ")}
          </p>
          <p className="text-[11px] text-slate-500">
            {summary.maturingSoonCount} {summary.maturingSoonCount === 1 ? "deposit" : "deposits"} maturing soon
          </p>
        </Card>
      </div>

      {/* Toolbar: Filters + Add + Export */}
      <Card className="p-3.5 border-slate-800 bg-slate-900/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400 font-medium">Holder:</span>
          <select
            value={holderFilter}
            onChange={(e) => setHolderFilter(e.target.value as any)}
            className="h-8 rounded-lg border border-slate-800 bg-slate-950 px-2.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          >
            <option value="All">All Holders</option>
            {HOLDERS.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>

          <span className="text-slate-400 font-medium ml-1">Category:</span>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as any)}
            className="h-8 rounded-lg border border-slate-800 bg-slate-950 px-2.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          >
            <option value="All">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={exportToExcel}
            disabled={filteredItems.length === 0}
            className="h-8 gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Excel</span>
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={openAddForm}
            className="h-8 gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add FD / Investment</span>
          </Button>
        </div>
      </Card>

      {/* Add / Edit Form */}
      {showForm && (
        <Card className="p-4 border-indigo-500/40 bg-slate-900/70 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-slate-100">
              {editingId ? "Edit FD / Investment" : "Add New FD / Investment"}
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
              <label className="text-[11px] text-slate-400">Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as InvestmentCategory })}
                className="w-full h-9 rounded-lg border border-slate-800 bg-slate-950 px-2.5 text-xs text-slate-200"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Account Holder</label>
              <select
                value={form.holder}
                onChange={(e) => setForm({ ...form, holder: e.target.value as InvestmentHolder })}
                className="w-full h-9 rounded-lg border border-slate-800 bg-slate-950 px-2.5 text-xs text-slate-200"
              >
                {HOLDERS.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Bank / Platform *</label>
              <Input
                type="text"
                value={form.institution}
                onChange={(e) => setForm({ ...form, institution: e.target.value })}
                placeholder="e.g. HDFC Bank, SBI, Parag Parikh"
                className="h-9 text-xs bg-slate-950 border-slate-800"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Principal Amount (₹) *</label>
              <Input
                type="number"
                step="any"
                min="1"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="e.g. 2500000"
                className="h-9 text-xs bg-slate-950 border-slate-800 font-mono"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Interest / Expected Rate (% p.a.)</label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
                placeholder="e.g. 7.1"
                className="h-9 text-xs bg-slate-950 border-slate-800 font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Start Date</label>
              <Input
                type="date"
                value={form.start_date}
                onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                className="h-9 text-xs bg-slate-950 border-slate-800"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Maturity Date (optional)</label>
              <Input
                type="date"
                value={form.maturity_date}
                onChange={(e) => setForm({ ...form, maturity_date: e.target.value })}
                className="h-9 text-xs bg-slate-950 border-slate-800"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Notes / Goal</label>
              <Input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="e.g. New House Reserve, Auto-renew"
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
                <span>{editingId ? "Update Entry" : "Save Entry"}</span>
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Investments Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/80 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/90 text-slate-400 uppercase tracking-wider font-semibold">
                <th className="py-3 px-3 whitespace-nowrap">Category</th>
                <th className="py-3 px-3 whitespace-nowrap">Holder</th>
                <th className="py-3 px-3">Bank / Platform</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Amount</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Rate %</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Est. Annual</th>
                <th className="py-3 px-3 whitespace-nowrap">Start</th>
                <th className="py-3 px-3 whitespace-nowrap">Maturity</th>
                <th className="py-3 px-3">Notes / Purpose</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {isLoading ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading investments...
                    </span>
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    No FDs or investments recorded yet. Click &quot;Add FD / Investment&quot; above to start tracking.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const estAnnual = ((item.amount || 0) * (item.interest_rate || 0)) / 100;
                  const remDays = daysUntil(item.maturity_date);
                  const isMaturingSoon = remDays !== null && remDays >= 0 && remDays <= 90;
                  const isMatured = remDays !== null && remDays < 0;

                  return (
                    <tr key={item.id} className="hover:bg-slate-900/40">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <Badge variant="outline" className="text-[10px] py-0 px-1.5 border-indigo-500/30 bg-indigo-500/10 text-indigo-300">
                          {item.category}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <Badge
                          variant="outline"
                          className={`text-[10px] py-0 px-1.5 ${
                            item.holder === "Self"
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                              : "border-sky-500/30 bg-sky-500/10 text-sky-300"
                          }`}
                        >
                          {item.holder}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-200">
                        {item.institution}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-400 whitespace-nowrap">
                        {formatINR(item.amount, "₹ ")}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300 whitespace-nowrap">
                        {item.interest_rate ? `${item.interest_rate.toFixed(2)}%` : "-"}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-400 whitespace-nowrap">
                        {estAnnual > 0 ? formatINR(estAnnual, "₹ ") : "-"}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-400 whitespace-nowrap">
                        {formatDisplayDate(item.start_date)}
                      </td>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-300">{formatDisplayDate(item.maturity_date)}</span>
                          {isMaturingSoon && (
                            <Badge className="text-[9px] py-0 px-1 bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              {remDays}d
                            </Badge>
                          )}
                          {isMatured && (
                            <Badge className="text-[9px] py-0 px-1 bg-rose-500/15 text-rose-300 border border-rose-500/30">
                              Matured
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 max-w-[220px] truncate" title={item.notes}>
                        {item.notes || "-"}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => openEditForm(item)}
                          className="p-1 rounded text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10"
                          title="Edit"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item.id)}
                          className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
