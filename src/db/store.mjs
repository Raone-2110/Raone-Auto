import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Local SQLite persistence for PramaanAuto test runs and pre-homologation dossiers.
 * Uses Node.js built-in node:sqlite (DatabaseSync).
 */
export class PramaanStore {
  constructor(dbPath = path.resolve(process.cwd(), 'data', 'pramaan.db')) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.#initSchema();
  }

  #initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS test_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_uid TEXT NOT NULL UNIQUE,
        module TEXT NOT NULL,
        standard TEXT NOT NULL,
        target_name TEXT NOT NULL,
        overall_status TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_test_runs_module ON test_runs(module);
      CREATE INDEX IF NOT EXISTS idx_test_runs_created ON test_runs(created_at DESC);
    `);
  }

  saveRun({ module, standard, targetName, overallStatus, summary, result }) {
    const runUid = `PRM-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const createdAt = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO test_runs (run_uid, module, standard, target_name, overall_status, summary_json, result_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      runUid,
      module,
      standard,
      targetName,
      overallStatus,
      JSON.stringify(summary || {}),
      JSON.stringify(result),
      createdAt
    );
    return { runUid, module, standard, targetName, overallStatus, createdAt };
  }

  listRuns(limit = 50) {
    const stmt = this.db.prepare(`
      SELECT id, run_uid, module, standard, target_name, overall_status, summary_json, created_at
      FROM test_runs
      ORDER BY id DESC
      LIMIT ?
    `);
    return stmt.all(limit).map((r) => ({
      ...r,
      summary: JSON.parse(r.summary_json)
    }));
  }

  getRun(runUid) {
    const stmt = this.db.prepare(`SELECT * FROM test_runs WHERE run_uid = ?`);
    const row = stmt.get(runUid);
    if (!row) return null;
    return {
      ...row,
      summary: JSON.parse(row.summary_json),
      result: JSON.parse(row.result_json)
    };
  }

  deleteRun(runUid) {
    const stmt = this.db.prepare(`DELETE FROM test_runs WHERE run_uid = ?`);
    return stmt.run(runUid);
  }

  buildDossierHtml(vehicleName = 'Indian EV / CV Platform') {
    const runs = this.listRuns(100);
    const total = runs.length;
    const passed = runs.filter((r) => r.overall_status === 'PASS').length;
    const failed = total - passed;

    const rowsHtml = runs
      .map(
        (r) => `
        <tr>
          <td><code>${escapeHtml(r.run_uid)}</code></td>
          <td>${escapeHtml(r.module)}</td>
          <td>${escapeHtml(r.standard)}</td>
          <td>${escapeHtml(r.target_name)}</td>
          <td><span class="badge ${r.overall_status === 'PASS' ? 'pass' : 'fail'}">${escapeHtml(r.overall_status)}</span></td>
          <td>${escapeHtml(r.created_at)}</td>
        </tr>`
      )
      .join('');

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>PramaanAuto Pre-Homologation Compliance Dossier</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 32px; color: #0f172a; }
    h1 { margin: 0 0 6px; font-size: 24px; }
    .meta { color: #475569; font-size: 13px; margin-bottom: 24px; }
    .kpis { display: flex; gap: 16px; margin-bottom: 24px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 18px; min-width: 140px; }
    .kpi strong { display: block; font-size: 22px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #f1f5f9; }
    .badge { padding: 2px 8px; border-radius: 999px; font-weight: 600; font-size: 11px; }
    .pass { background: #dcfce7; color: #166534; }
    .fail { background: #fee2e2; color: #991b1b; }
  </style>
</head>
<body>
  <h1>PramaanAuto — ARAI / ICAT Pre-Homologation Dossier</h1>
  <div class="meta">Platform: ${escapeHtml(vehicleName)} | Generated: ${new Date().toISOString()} | Standards: AIS-156, AIS-173, AIS-162/186/188, AIS-189/190</div>
  <div class="kpis">
    <div class="kpi"><span>Total Tests</span><strong>${total}</strong></div>
    <div class="kpi"><span>Passed</span><strong style="color:#166534">${passed}</strong></div>
    <div class="kpi"><span>Failed</span><strong style="color:#991b1b">${failed}</strong></div>
  </div>
  <table>
    <thead>
      <tr><th>Run ID</th><th>Module</th><th>Standard</th><th>Target / Specimen</th><th>Status</th><th>Timestamp</th></tr>
    </thead>
    <tbody>${rowsHtml || '<tr><td colspan="6">No test runs recorded yet.</td></tr>'}</tbody>
  </table>
</body>
</html>`;
  }

  close() {
    this.db.close();
  }
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
