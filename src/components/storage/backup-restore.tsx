"use client";

import React, { useRef, useState, useEffect, useCallback } from "react";
import {
  Download,
  Upload,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Cloud,
  RefreshCw,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { Card } from "../ui/card";
import { Button } from "../ui/button";

interface CloudBackupItem {
  name: string;
  size: number;
  updated_at: string | null;
}

interface BackupRestoreProps {
  onRestoreCompleted: () => Promise<void>;
}

export function BackupRestore({ onRestoreCompleted }: BackupRestoreProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isBackingUpCloud, setIsBackingUpCloud] = useState(false);
  const [isLoadingCloud, setIsLoadingCloud] = useState(false);
  const [cloudBackups, setCloudBackups] = useState<CloudBackupItem[]>([]);
  const [retentionDays, setRetentionDays] = useState(14);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  const loadCloudBackups = useCallback(async () => {
    setIsLoadingCloud(true);
    try {
      const res = await fetch("/api/backup/cloud");
      if (res.ok) {
        const data = await res.json();
        setCloudBackups(data.backups || []);
        if (data.retentionDays) setRetentionDays(data.retentionDays);
      }
    } catch {
      // Silently ignore if offline/unconfigured
    } finally {
      setIsLoadingCloud(false);
    }
  }, []);

  useEffect(() => {
    loadCloudBackups();
  }, [loadCloudBackups]);

  const handleExport = () => {
    window.location.href = "/api/backup/export";
  };

  const restoreFromJsonText = async (jsonText: string) => {
    setIsRestoring(true);
    setMessage("Restoring and deduplicating backup...");
    setIsError(false);

    try {
      const res = await fetch("/api/backup/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: jsonText,
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to restore backup");
      }

      setMessage(
        `Successfully restored ${data.restoredParties} party names and ${data.transactionsResult?.inserted || 0} transactions.`
      );
      await onRestoreCompleted();
    } catch (err: any) {
      setIsError(true);
      setMessage(err.message || "Failed to import backup");
    } finally {
      setIsRestoring(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await restoreFromJsonText(text);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleCloudBackupNow = async () => {
    setIsBackingUpCloud(true);
    setMessage("Creating cloud backup snapshot...");
    setIsError(false);

    try {
      const res = await fetch("/api/backup/cloud", { method: "POST" });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to create cloud backup");
      }

      const sizeMB = (data.sizeBytes / (1024 * 1024)).toFixed(2);
      setMessage(
        `Cloud backup saved: ${data.filename} (${sizeMB} MB, ${data.counts?.transactions || 0} txns).`
      );
      await loadCloudBackups();
    } catch (err: any) {
      setIsError(true);
      setMessage(err.message || "Cloud backup failed");
    } finally {
      setIsBackingUpCloud(false);
    }
  };

  const handleCloudRestore = async (filename: string) => {
    setIsRestoring(true);
    setMessage(`Downloading ${filename} from cloud...`);
    setIsError(false);
    try {
      const res = await fetch(`/api/backup/cloud?file=${encodeURIComponent(filename)}`);
      if (!res.ok) {
        throw new Error("Failed to download cloud backup");
      }
      const text = await res.text();
      await restoreFromJsonText(text);
    } catch (err: any) {
      setIsError(true);
      setMessage(err.message || "Failed to restore cloud backup");
      setIsRestoring(false);
    }
  };

  const formatSize = (bytes: number) => {
    if (!bytes) return "—";
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / 1024).toFixed(0)} KB`;
  };

  return (
    <Card className="p-4 border-slate-800 bg-slate-900/40 space-y-4">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <h4 className="text-xs font-semibold text-slate-200">
            Backup & Restore Center (Full JSON Snapshot)
          </h4>
        </div>

        <p className="text-xs text-slate-400">
          Export a complete snapshot of all historical bank transactions, counterparty mappings, and
          assigned labels, or manage automatic daily cloud backups.
        </p>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            className="h-8 gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Full JSON Backup</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={isRestoring}
            className="h-8 gap-1.5 text-xs"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Restore from Backup File</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleCloudBackupNow}
            disabled={isBackingUpCloud || isRestoring}
            className="h-8 gap-1.5 text-xs border-indigo-500/30 text-indigo-300 hover:bg-indigo-500/10"
          >
            {isBackingUpCloud ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Cloud className="h-3.5 w-3.5" />
            )}
            <span>Backup to Cloud Now</span>
          </Button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>
      </div>

      {/* Cloud Auto-Backups List */}
      <div className="border-t border-slate-800/80 pt-3 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cloud className="h-3.5 w-3.5 text-indigo-400" />
            <span className="text-xs font-semibold text-slate-300">
              Automatic Daily Cloud Backups (Last {retentionDays} Days)
            </span>
          </div>
          <button
            type="button"
            onClick={loadCloudBackups}
            disabled={isLoadingCloud}
            className="text-[11px] text-slate-400 hover:text-slate-200 flex items-center gap-1"
          >
            <RefreshCw className={`h-3 w-3 ${isLoadingCloud ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>

        {cloudBackups.length === 0 ? (
          <p className="text-[11px] text-slate-500 italic">
            No cloud backups saved yet. Click &quot;Backup to Cloud Now&quot; to create your first snapshot (auto-runs daily at 7:30 AM IST).
          </p>
        ) : (
          <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
            {cloudBackups.map((b) => (
              <div
                key={b.name}
                className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-950/60 border border-slate-800/80 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-slate-200 truncate">{b.name}</span>
                  <span className="text-[11px] text-slate-500 shrink-0">
                    {formatSize(b.size)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={`/api/backup/cloud?file=${encodeURIComponent(b.name)}&download=1`}
                    className="px-2 py-1 rounded text-[11px] text-slate-300 hover:bg-slate-800 flex items-center gap-1"
                  >
                    <Download className="h-3 w-3" />
                    <span>Download</span>
                  </a>
                  <button
                    type="button"
                    disabled={isRestoring}
                    onClick={() => handleCloudRestore(b.name)}
                    className="px-2 py-1 rounded text-[11px] text-indigo-300 hover:bg-indigo-500/15 flex items-center gap-1 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Restore</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {message && (
        <div
          className={`p-2.5 rounded-lg border text-xs flex items-center gap-2 ${
            isError
              ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
              : "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
          }`}
        >
          {isError ? (
            <AlertCircle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{message}</span>
        </div>
      )}
    </Card>
  );
}
