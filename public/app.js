const tabTitles = {
  overview: ['Pre-Homologation Overview', 'Unified compliance validation for Indian EVs, Commercial Vehicles, and Testing Agencies'],
  thermal: ['AIS-156 Thermal Propagation & BMS Validator', 'Annex 8J 5-minute early warning, contactor isolation, cell delta, and RFID traceability'],
  ble: ['AIS-156 Amendment 5 BLE Cybersecurity Auditor', 'Automated GATT surface inspection & wireless replay/command-injection check'],
  adas: ['India-Edge ADAS Validator (AIS-162 / 186 / 188)', 'Commercial vehicle AEBS TTC<=3.0s timing, auto-rickshaw/2W cut-in replay & Bharat NCAP 2.0'],
  avas: ['AIS-173 AVAS Acoustic DSP Analyzer', 'IEC 61672 A-weighted 1/3-octave (160 Hz - 5 kHz) & >=0.8%/km/h pitch-shift check'],
  ota: ['AIS-189 / AIS-190 OTA SUMS & CSMS Impact', 'RXSWIN verification and ARAI/ICAT Extension of Approval (EoA) decision engine']
};

const state = {
  adasFrames: [],
  adasPlaying: false,
  adasTimer: null,
  adasIndex: 0
};

// Tab navigation
document.getElementById('navList').addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-item');
  if (!btn) return;
  const tab = btn.dataset.tab;
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b === btn));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
  document.getElementById('pageTitle').textContent = tabTitles[tab][0];
  document.getElementById('pageSubtitle').textContent = tabTitles[tab][1];
});

async function apiJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function fetchSampleText(name) {
  const res = await fetch(`/api/samples/${name}`);
  if (!res.ok) throw new Error(`Sample ${name} not found`);
  return res.text();
}

function setBadge(el, status) {
  el.textContent = status;
  el.className = `badge ${status === 'PASS' ? 'pass' : status === 'WARN' ? 'warn' : 'fail'}`;
}

function renderChecks(container, items) {
  container.innerHTML = items
    .map(
      (c) => `
      <div class="check-item">
        <div class="check-top">
          <span>${escapeHtml(c.id)} · ${escapeHtml(c.title)}</span>
          <span class="badge ${c.status === 'PASS' ? 'pass' : c.status === 'WARN' ? 'warn' : 'fail'}">${escapeHtml(c.status)}</span>
        </div>
        <div class="check-detail">
          <strong>${escapeHtml(c.clause)}</strong>
          ${c.measured ? ` · Measured: <code>${escapeHtml(c.measured)}</code> (Req: <code>${escapeHtml(c.threshold)}</code>)` : ''}
          <div>${escapeHtml(c.detail)}</div>
          ${c.remediation ? `<div style="color:#38bdf8;margin-top:4px;">Fix: ${escapeHtml(c.remediation)}</div>` : ''}
        </div>
      </div>`
    )
    .join('');
}

function renderMiniKpis(container, entries) {
  container.innerHTML = entries
    .map(([label, val]) => `<div class="mini-kpi"><span>${escapeHtml(label)}</span><strong>${escapeHtml(val)}</strong></div>`)
    .join('');
}

function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Overview & SQLite Runs
async function refreshOverview() {
  const { runs } = await apiJson('/api/runs?limit=30');
  const total = runs.length;
  const passed = runs.filter((r) => r.overall_status === 'PASS').length;
  const rate = total ? `${Math.round((passed / total) * 100)}%` : '—';
  const modulesCovered = new Set(runs.map((r) => r.module)).size;

  document.getElementById('overviewKpis').innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Saved Compliance Runs</div><div class="kpi-value">${total}</div></div>
    <div class="kpi-card"><div class="kpi-label">Overall Pass Rate</div><div class="kpi-value" style="color:#22c55e">${rate}</div></div>
    <div class="kpi-card"><div class="kpi-label">AIS Modules Audited</div><div class="kpi-value" style="color:#38bdf8">${modulesCovered} / 5</div></div>
    <div class="kpi-card"><div class="kpi-label">Local Storage</div><div class="kpi-value" style="font-size:16px">node:sqlite</div></div>
  `;

  const tbody = document.getElementById('runsTableBody');
  tbody.innerHTML = runs.length
    ? runs
        .map(
          (r) => `
          <tr>
            <td><code>${escapeHtml(r.run_uid)}</code></td>
            <td>${escapeHtml(r.module)}</td>
            <td>${escapeHtml(r.standard)}</td>
            <td>${escapeHtml(r.target_name)}</td>
            <td><span class="badge ${r.overall_status === 'PASS' ? 'pass' : 'fail'}">${escapeHtml(r.overall_status)}</span></td>
            <td>${escapeHtml(r.created_at.slice(0, 19).replace('T', ' '))}</td>
            <td><button class="btn btn-ghost" data-del-run="${escapeHtml(r.run_uid)}">Delete</button></td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="7" style="color:#94a3b8">No saved runs yet. Click "Run Sample Suite" above to execute all 5 Indian AIS checks.</td></tr>';
}

document.getElementById('runsTableBody').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-del-run]');
  if (!btn) return;
  await apiJson(`/api/runs/${btn.dataset.delRun}`, { method: 'DELETE' });
  await refreshOverview();
});
document.getElementById('refreshRunsBtn').addEventListener('click', refreshOverview);

// Thermal Engine UI
async function loadThermalSample(file) {
  document.getElementById('thermalCsvInput').value = await fetchSampleText(file);
}
document.getElementById('loadThermalPass').addEventListener('click', () => loadThermalSample('ais156-thermal-pass.csv'));
document.getElementById('loadThermalFail').addEventListener('click', () => loadThermalSample('ais156-thermal-fail.csv'));
document.getElementById('thermalFileInput').addEventListener('change', async (e) => {
  if (e.target.files[0]) document.getElementById('thermalCsvInput').value = await e.target.files[0].text();
});

document.getElementById('runThermalBtn').addEventListener('click', async () => {
  const csvText = document.getElementById('thermalCsvInput').value;
  const packId = document.getElementById('thermalPackId').value;
  const rfidTagId = document.getElementById('thermalRfid').value;
  const res = await apiJson('/api/analyze/thermal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ csvText, packId, rfidTagId })
  });
  setBadge(document.getElementById('thermalStatusBadge'), res.overallStatus);
  renderMiniKpis(document.getElementById('thermalMetrics'), [
    ['Peak Temp', `${res.metrics.maxTempC} °C`],
    ['Warning Lead', res.metrics.warningLeadTimeSec !== null ? `${res.metrics.warningLeadTimeSec} s` : 'N/A'],
    ['Max Delta V', `${res.metrics.maxDeltaCellV} V`],
    ['Max dT/dt', `${res.metrics.maxRateCPerSec} °C/s`]
  ]);
  renderChecks(document.getElementById('thermalChecks'), res.checks);
  drawThermalChart(res);
  refreshOverview();
});

function drawThermalChart(res) {
  const canvas = document.getElementById('thermalCanvas');
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const series = res.series;
  const pad = { l: 46, r: 18, t: 20, b: 28 };
  const maxT = Math.max(160, ...series.map((s) => s.maxCellTempC));
  const minT = 20;
  const maxTime = Math.max(1, series[series.length - 1].timeSec);

  const xOf = (t) => pad.l + (t / maxTime) * (w - pad.l - pad.r);
  const yOf = (temp) => h - pad.b - ((temp - minT) / (maxT - minT)) * (h - pad.t - pad.b);

  ctx.strokeStyle = '#1e293b';
  for (let g = 40; g <= 160; g += 40) {
    const y = yOf(g);
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
    ctx.fillStyle = '#64748b'; ctx.font = '11px sans-serif'; ctx.fillText(`${g}°C`, 6, y + 4);
  }

  // Max cell temp line
  ctx.strokeStyle = '#f97316';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  series.forEach((p, idx) => {
    const x = xOf(p.timeSec), y = yOf(p.maxCellTempC);
    if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Markers for warning and severe event
  const drawMarker = (tSec, color, label) => {
    if (tSec === null || tSec === undefined) return;
    const x = xOf(tSec);
    ctx.strokeStyle = color; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, h - pad.b); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color; ctx.font = '11px sans-serif'; ctx.fillText(label, x + 4, pad.t + 12);
  };
  drawMarker(res.metrics.firstWarningTimeSec, '#eab308', 'Warning');
  drawMarker(res.metrics.severeThermalEventTimeSec, '#ef4444', 'Severe Event');
}

// BLE Security UI
async function loadBleSample(file) {
  document.getElementById('bleJsonInput').value = await fetchSampleText(file);
}
document.getElementById('loadBleVuln').addEventListener('click', () => loadBleSample('ais156-ble-vulnerable.json'));
document.getElementById('loadBleHardened').addEventListener('click', () => loadBleSample('ais156-ble-hardened.json'));
document.getElementById('bleFileInput').addEventListener('change', async (e) => {
  if (e.target.files[0]) document.getElementById('bleJsonInput').value = await e.target.files[0].text();
});
document.getElementById('runBleBtn').addEventListener('click', async () => {
  const profile = document.getElementById('bleJsonInput').value;
  const res = await apiJson('/api/analyze/ble', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile })
  });
  setBadge(document.getElementById('bleStatusBadge'), res.overallStatus);
  renderMiniKpis(document.getElementById('bleMetrics'), [
    ['Risk Score', `${res.riskScore} / 100`],
    ['Rating', res.riskRating],
    ['Checks Passed', `${res.summary.passed} / ${res.summary.totalChecks}`],
    ['Packets Analyzed', res.summary.tracePacketsAnalyzed]
  ]);
  renderChecks(document.getElementById('bleFindings'), res.findings);
  refreshOverview();
});

// ADAS UI & Animated 2D Replay
async function loadAdasSample() {
  document.getElementById('adasCsvInput').value = await fetchSampleText('adas-auto-cutin-pass.csv');
}
document.getElementById('loadAdasPass').addEventListener('click', loadAdasSample);
document.getElementById('adasFileInput').addEventListener('change', async (e) => {
  if (e.target.files[0]) document.getElementById('adasCsvInput').value = await e.target.files[0].text();
});

document.getElementById('runAdasBtn').addEventListener('click', async () => {
  const csvText = document.getElementById('adasCsvInput').value;
  const scenarioName = document.getElementById('adasScenarioName').value;
  const targetType = document.getElementById('adasTargetType').value;
  const res = await apiJson('/api/analyze/adas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ csvText, scenarioName, targetType })
  });
  setBadge(document.getElementById('adasStatusBadge'), res.overallStatus);
  renderMiniKpis(document.getElementById('adasMetrics'), [
    ['Min TTC', res.metrics.minTtcSec !== null ? `${res.metrics.minTtcSec} s` : 'N/A'],
    ['AEB Trigger TTC', res.metrics.firstAebTtcSec !== null ? `${res.metrics.firstAebTtcSec} s` : 'None'],
    ['Peak Decel', `${res.metrics.maxDecelMps2} m/s²`],
    ['Min Clearance', `${res.metrics.minGapM} m`]
  ]);
  renderChecks(document.getElementById('adasChecks'), res.checks);

  state.adasFrames = res.frames;
  state.adasIndex = 0;
  const scrubber = document.getElementById('adasScrubber');
  scrubber.max = Math.max(0, res.frames.length - 1);
  scrubber.value = 0;
  drawAdasFrame(0);
  refreshOverview();
});

function drawAdasFrame(idx) {
  const frames = state.adasFrames;
  if (!frames.length) return;
  const f = frames[idx];
  const canvas = document.getElementById('adasCanvas');
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Draw two-lane Indian highway strip
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 40, w, 160);
  ctx.strokeStyle = '#f8fafc';
  ctx.setLineDash([18, 14]);
  ctx.beginPath(); ctx.moveTo(0, 120); ctx.lineTo(w, 120); ctx.stroke();
  ctx.setLineDash([]);

  const egoScreenX = 90;
  const egoCenterY = 85 + f.laneOffsetM * 18;
  const pxPerMeter = 7.5;
  const targetScreenX = egoScreenX + 52 + f.targetDistM * pxPerMeter;
  const targetScreenY = 85 + f.targetLatM * 22;

  // Ego bus/truck
  ctx.fillStyle = f.aebActive ? '#ef4444' : f.fcwActive ? '#eab308' : '#38bdf8';
  ctx.fillRect(egoScreenX, egoCenterY - 16, 52, 32);
  ctx.fillStyle = '#fff';
  ctx.font = '10px sans-serif';
  ctx.fillText('EGO', egoScreenX + 14, egoCenterY + 4);

  // Target (Auto-rickshaw / 2W / Pedestrian)
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(targetScreenX, targetScreenY - 12, 26, 24);
  ctx.fillStyle = '#022c22';
  ctx.fillText('AUTO', targetScreenX + 1, targetScreenY + 3);

  // Radar cone
  ctx.fillStyle = f.aebActive ? 'rgba(239,68,68,0.22)' : 'rgba(56,189,248,0.14)';
  ctx.beginPath();
  ctx.moveTo(egoScreenX + 52, egoCenterY);
  ctx.lineTo(egoScreenX + 280, egoCenterY - 36);
  ctx.lineTo(egoScreenX + 280, egoCenterY + 36);
  ctx.closePath();
  ctx.fill();

  document.getElementById('adasFrameReadout').textContent =
    `t=${f.timeSec}s | v=${f.egoSpeedKmh} km/h | gap=${f.targetDistM}m | TTC=${f.ttcSec ?? '∞'}s | ${f.aebActive ? 'AEB ON' : f.fcwActive ? 'FCW' : 'CLEAR'}`;
}

document.getElementById('adasScrubber').addEventListener('input', (e) => {
  state.adasIndex = Number(e.target.value);
  drawAdasFrame(state.adasIndex);
});

document.getElementById('adasPlayBtn').addEventListener('click', () => {
  if (!state.adasFrames.length) return;
  if (state.adasPlaying) {
    clearInterval(state.adasTimer);
    state.adasPlaying = false;
  } else {
    state.adasPlaying = true;
    state.adasTimer = setInterval(() => {
      state.adasIndex = (state.adasIndex + 1) % state.adasFrames.length;
      document.getElementById('adasScrubber').value = state.adasIndex;
      drawAdasFrame(state.adasIndex);
    }, 80);
  }
});

// AVAS UI
async function runAvasPayload(payload) {
  const res = await apiJson('/api/analyze/avas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  setBadge(document.getElementById('avasStatusBadge'), res.overallStatus);
  const pt10 = res.points.find((p) => p.speedKmh === 10);
  const pt20 = res.points.find((p) => p.speedKmh === 20);
  renderMiniKpis(document.getElementById('avasMetrics'), [
    ['10 km/h SPL', pt10 ? `${pt10.overallDbA} dB(A)` : 'N/A'],
    ['20 km/h SPL', pt20 ? `${pt20.overallDbA} dB(A)` : 'N/A'],
    ['Pitch Shift', res.pitchShiftPctPerKmh !== null ? `${res.pitchShiftPctPerKmh}% / km/h` : 'N/A']
  ]);
  renderChecks(document.getElementById('avasChecks'), res.checks);
  drawAvasChart(pt20 || pt10 || res.points[0]);
  refreshOverview();
}

document.getElementById('runAvasSamplePass').addEventListener('click', () =>
  runAvasPayload({ sampleMode: 'pass', vehicleModel: document.getElementById('avasModel').value })
);
document.getElementById('runAvasSampleFail').addEventListener('click', () =>
  runAvasPayload({ sampleMode: 'fail', vehicleModel: `${document.getElementById('avasModel').value}-NoPitch` })
);

document.getElementById('runAvasUploadBtn').addEventListener('click', async () => {
  const f10 = document.getElementById('avasWav10').files[0];
  const f20 = document.getElementById('avasWav20').files[0];
  const fRev = document.getElementById('avasWavRev').files[0];
  if (!f10 || !f20) {
    alert('Please select both 10 km/h and 20 km/h WAV files.');
    return;
  }
  const toB64 = async (f) => btoa(String.fromCharCode(...new Uint8Array(await f.arrayBuffer())));
  const files = [
    { speedKmh: 10, wavBase64: await toB64(f10) },
    { speedKmh: 20, wavBase64: await toB64(f20) }
  ];
  if (fRev) files.push({ speedKmh: 'reverse', wavBase64: await toB64(fRev) });
  await runAvasPayload({ vehicleModel: document.getElementById('avasModel').value, files });
});

function drawAvasChart(point) {
  if (!point) return;
  const canvas = document.getElementById('avasCanvas');
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const bands = point.bandCheck ? point.bandCheck.bandsWithThreshold : point.bands;
  const pad = { l: 42, r: 16, t: 24, b: 34 };
  const barW = (w - pad.l - pad.r) / bands.length;

  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px sans-serif';
  ctx.fillText(`${point.label} — 1/3-Octave Spectrum (160 Hz – 5 kHz)`, pad.l, 14);

  bands.forEach((b, i) => {
    const x = pad.l + i * barW + 3;
    const bw = Math.max(8, barW - 6);
    const norm = Math.max(0, Math.min(1, b.levelDbA / 80));
    const bh = norm * (h - pad.t - pad.b);
    const y = h - pad.b - bh;
    ctx.fillStyle = b.pass ? '#22c55e' : '#38bdf8';
    ctx.fillRect(x, y, bw, bh);

    if (b.minRequiredDbA) {
      const ty = h - pad.b - (b.minRequiredDbA / 80) * (h - pad.t - pad.b);
      ctx.strokeStyle = '#ef4444';
      ctx.beginPath(); ctx.moveTo(x - 1, ty); ctx.lineTo(x + bw + 1, ty); ctx.stroke();
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '9px sans-serif';
    ctx.fillText(String(b.centerHz), x, h - 14);
  });
}

// OTA UI
async function loadOtaSample() {
  document.getElementById('otaJsonInput').value = await fetchSampleText('ais190-ota-manifest.json');
}
document.getElementById('loadOtaSample').addEventListener('click', loadOtaSample);
document.getElementById('runOtaBtn').addEventListener('click', async () => {
  const manifest = document.getElementById('otaJsonInput').value;
  const res = await apiJson('/api/analyze/ota', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ manifest })
  });
  setBadge(document.getElementById('otaStatusBadge'), res.overallStatus);
  document.getElementById('otaDecisionBanner').textContent =
    `Decision: ${res.rolloutDecision} | Impacted Standards: ${res.impactedStandards.join(', ')} | EoA Required: ${res.requiresExtensionOfApproval ? 'YES' : 'NO'}`;
  renderChecks(document.getElementById('otaChecks'), res.checks);
  refreshOverview();
});

// Run full sample suite across all 5 modules
document.getElementById('runFullSuiteBtn').addEventListener('click', async () => {
  await loadThermalSample('ais156-thermal-pass.csv');
  document.getElementById('runThermalBtn').click();
  await loadBleSample('ais156-ble-hardened.json');
  document.getElementById('runBleBtn').click();
  await loadAdasSample();
  document.getElementById('runAdasBtn').click();
  await runAvasPayload({ sampleMode: 'pass', vehicleModel: 'Garuda-EV-Sedan' });
  await loadOtaSample();
  document.getElementById('runOtaBtn').click();
});

// Initialize default sample textareas + overview
(async function init() {
  await Promise.all([
    loadThermalSample('ais156-thermal-pass.csv'),
    loadBleSample('ais156-ble-vulnerable.json'),
    loadAdasSample(),
    loadOtaSample()
  ]);
  await refreshOverview();
})();
