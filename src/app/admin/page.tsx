"use client";

import { useCallback, useEffect, useState } from "react";

interface AdminAccount {
  id: string;
  username: string;
  instagramUserId: string;
  connectionStatus: "connected" | "expired" | "revoked" | "error";
  tokenExpiresAt: string | null;
  lastMediaSyncAt: string | null;
  lastMetricsSyncAt: string | null;
  needsReconnect: boolean;
}

interface JobLogEntry {
  id: string;
  username: string | null;
  media_id: string | null;
  job_type: string;
  status: string;
  attempts: number;
  error_message: string | null;
  created_at: string;
}

interface MediaErrorEntry {
  instagram_media_id: string;
  username: string | null;
  permalink: string | null;
  last_error: string | null;
  updated_at: string;
}

function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const STATUS_COLOR: Record<string, string> = {
  connected: "#22c55e",
  expired: "#f5a524",
  revoked: "#ef4444",
  error: "#ef4444",
};

export default function AdminPage() {
  const [accounts, setAccounts] = useState<AdminAccount[] | null>(null);
  const [jobs, setJobs] = useState<JobLogEntry[]>([]);
  const [mediaErrors, setMediaErrors] = useState<MediaErrorEntry[]>([]);
  const [onlyFailedJobs, setOnlyFailedJobs] = useState(true);
  const [loading, setLoading] = useState(false);
  const [syncingId, setSyncingId] = useState<string | "all" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);

  const hasConnectedAccount = (accounts ?? []).some((a) => a.connectionStatus === "connected");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [accountsRes, logsRes] = await Promise.all([
        fetch("/api/admin/accounts"),
        fetch(`/api/admin/logs?onlyFailed=${onlyFailedJobs}&limit=50`),
      ]);
      if (!accountsRes.ok || !logsRes.ok) throw new Error("Failed to load admin data");
      const accountsData = await accountsRes.json();
      const logsData = await logsRes.json();
      setAccounts(accountsData.accounts);
      setJobs(logsData.jobs);
      setMediaErrors(logsData.mediaErrors);
      setLastRefreshed(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong loading the dashboard");
    } finally {
      setLoading(false);
    }
  }, [onlyFailedJobs]);

  useEffect(() => {
    load();
  }, [load]);

  async function syncNow(accountId?: string) {
    setSyncingId(accountId ?? "all");
    setError(null);
    try {
      const res = await fetch("/api/admin/sync-now", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accountId ? { accountId } : {}),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const message = typeof body.error === "string" ? body.error : JSON.stringify(body.error);
        throw new Error(message || `Sync request failed (${res.status})`);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncingId(null);
    }
  }

  return (
    <main className="wrap">
      <style jsx>{`
        .wrap {
          min-height: 100vh;
          background: #0b0e14;
          color: #e6e8ee;
          font-family: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace;
          padding: 32px 24px 80px;
        }
        .header {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
          max-width: 1080px;
          margin: 0 auto 28px;
          border-bottom: 1px solid #1f2430;
          padding-bottom: 18px;
        }
        .title {
          font-size: 20px;
          letter-spacing: 0.02em;
          margin: 0;
          color: #f5f6f8;
        }
        .title .dim {
          color: #6b7280;
          font-weight: 400;
        }
        .meta {
          font-size: 12px;
          color: #6b7280;
        }
        .container {
          max-width: 1080px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 28px;
        }
        .panel {
          border: 1px solid #1f2430;
          border-radius: 6px;
          background: #10141d;
        }
        .panel-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 14px 16px;
          border-bottom: 1px solid #1f2430;
        }
        .panel-title {
          font-size: 13px;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: #9aa1af;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;
        }
        th {
          text-align: left;
          font-weight: 400;
          color: #6b7280;
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          padding: 10px 16px;
          border-bottom: 1px solid #1f2430;
        }
        td {
          padding: 10px 16px;
          border-bottom: 1px solid #161a24;
          color: #d5d8e0;
          vertical-align: top;
        }
        tr:last-child td {
          border-bottom: none;
        }
        .dot {
          display: inline-block;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          margin-right: 8px;
        }
        .btn {
          background: #1a2030;
          color: #e6e8ee;
          border: 1px solid #2a3244;
          border-radius: 4px;
          padding: 6px 12px;
          font-size: 12px;
          font-family: inherit;
          cursor: pointer;
        }
        .btn:hover {
          background: #232b3d;
        }
        .btn:disabled {
          opacity: 0.5;
          cursor: default;
        }
        .btn.primary {
          background: #2b5fd9;
          border-color: #2b5fd9;
        }
        .btn.primary:hover {
          background: #3568e0;
        }
        .btn.warn {
          background: #3a2417;
          border-color: #5c3a20;
          color: #f5a524;
        }
        .pill {
          font-size: 11px;
          padding: 2px 8px;
          border-radius: 999px;
          background: #1a2030;
          color: #9aa1af;
        }
        .error-banner {
          background: #2a1418;
          border: 1px solid #5c2530;
          color: #ff9aa8;
          padding: 10px 14px;
          border-radius: 6px;
          font-size: 13px;
          max-width: 1080px;
          margin: 0 auto 20px;
        }
        .empty {
          padding: 24px 16px;
          color: #6b7280;
          font-size: 13px;
        }
        .mono-id {
          color: #7c8494;
          font-size: 12px;
        }
        .err-text {
          color: #ff9aa8;
          font-size: 12px;
          max-width: 420px;
          white-space: pre-wrap;
          word-break: break-word;
        }
        .toolbar {
          display: flex;
          gap: 8px;
          align-items: center;
        }
        .checkbox-label {
          font-size: 12px;
          color: #9aa1af;
          display: flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
        }
      `}</style>

      <div className="header">
        <h1 className="title">
          Reels Sync <span className="dim">/ admin</span>
        </h1>
        <div className="toolbar">
          <span className="meta">
            {lastRefreshed ? `Refreshed ${timeAgo(lastRefreshed.toISOString())}` : ""}
          </span>
          <button className="btn" onClick={() => load()} disabled={loading}>
            {loading ? "Loading…" : "Refresh"}
          </button>
          <a className="btn" href="/api/auth/instagram" style={{ textDecoration: "none" }}>
            + Connect account
          </a>
          <button
            className="btn primary"
            onClick={() => syncNow()}
            disabled={syncingId !== null || !hasConnectedAccount}
            title={hasConnectedAccount ? undefined : "Connect an account first"}
          >
            {syncingId === "all" ? "Syncing…" : "Sync all now"}
          </button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="container">
        <section className="panel">
          <div className="panel-head">
            <span className="panel-title">Connected accounts</span>
          </div>
          {!accounts || accounts.length === 0 ? (
            <div className="empty">
              No accounts yet.{" "}
              <a href="/api/auth/instagram" style={{ color: "#7ea6ff" }}>
                Connect an Instagram account
              </a>{" "}
              to get started.
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Status</th>
                  <th>Last media sync</th>
                  <th>Last metrics sync</th>
                  <th>Token expires</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td>
                      @{a.username}
                      <div className="mono-id">{a.instagramUserId}</div>
                    </td>
                    <td>
                      <span className="dot" style={{ background: STATUS_COLOR[a.connectionStatus] }} />
                      {a.connectionStatus}
                    </td>
                    <td>{timeAgo(a.lastMediaSyncAt)}</td>
                    <td>{timeAgo(a.lastMetricsSyncAt)}</td>
                    <td>{a.tokenExpiresAt ? new Date(a.tokenExpiresAt).toLocaleDateString() : "—"}</td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        {a.needsReconnect && (
                          <a className="btn warn" href="/api/auth/instagram" style={{ textDecoration: "none" }}>
                            Reconnect
                          </a>
                        )}
                        <button
                          className="btn"
                          onClick={() => syncNow(a.id)}
                          disabled={syncingId !== null || a.connectionStatus !== "connected"}
                        >
                          {syncingId === a.id ? "Syncing…" : "Sync now"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <span className="panel-title">Error log — sync jobs</span>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={onlyFailedJobs}
                onChange={(e) => setOnlyFailedJobs(e.target.checked)}
              />
              Failed only
            </label>
          </div>
          {jobs.length === 0 ? (
            <div className="empty">No {onlyFailedJobs ? "failed " : ""}job runs yet.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Account</th>
                  <th>Job</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>Error</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td>{timeAgo(j.created_at)}</td>
                    <td>{j.username ? `@${j.username}` : "—"}</td>
                    <td>
                      <span className="pill">{j.job_type}</span>
                    </td>
                    <td style={{ color: j.status === "failed" ? "#ff9aa8" : "#9aa1af" }}>{j.status}</td>
                    <td>{j.attempts}</td>
                    <td className="err-text">{j.error_message ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <span className="panel-title">Error log — Reels</span>
          </div>
          {mediaErrors.length === 0 ? (
            <div className="empty">No Reels currently in an error state.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Account</th>
                  <th>Media</th>
                  <th>Error</th>
                </tr>
              </thead>
              <tbody>
                {mediaErrors.map((m) => (
                  <tr key={m.instagram_media_id}>
                    <td>{timeAgo(m.updated_at)}</td>
                    <td>{m.username ? `@${m.username}` : "—"}</td>
                    <td>
                      {m.permalink ? (
                        <a href={m.permalink} target="_blank" rel="noreferrer" style={{ color: "#7ea6ff" }}>
                          {m.instagram_media_id}
                        </a>
                      ) : (
                        <span className="mono-id">{m.instagram_media_id}</span>
                      )}
                    </td>
                    <td className="err-text">{m.last_error ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </main>
  );
}
