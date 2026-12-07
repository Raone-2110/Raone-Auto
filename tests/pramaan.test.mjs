import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { generateAllSamples } from '../src/samples/generate-samples.mjs';
import { analyzeThermalTelemetry } from '../src/engines/ais156-thermal.mjs';
import { auditBmsBleSecurity } from '../src/engines/ais156-ble-security.mjs';
import { validateAdasScenario } from '../src/engines/adas-india-validator.mjs';
import { auditAvasCompliance, aWeightingDb } from '../src/engines/ais173-avas-dsp.mjs';
import { evaluateOtaUpdateImpact } from '../src/engines/ais190-ota-sums.mjs';
import { createPramaanServer } from '../src/server.mjs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pramaan-test-'));
const samplesDir = path.join(tmpDir, 'samples');
generateAllSamples(samplesDir);

test('AIS-156 Thermal Propagation: passes 5-minute warning lead and fails late warning', () => {
  const passCsv = fs.readFileSync(path.join(samplesDir, 'ais156-thermal-pass.csv'), 'utf8');
  const passRes = analyzeThermalTelemetry(passCsv, { packId: 'PACK-PASS', rfidTagId: 'IND-RFID-1001' });
  assert.equal(passRes.overallStatus, 'PASS');
  assert.ok(passRes.metrics.warningLeadTimeSec >= 300);

  const failCsv = fs.readFileSync(path.join(samplesDir, 'ais156-thermal-fail.csv'), 'utf8');
  const failRes = analyzeThermalTelemetry(failCsv, { packId: 'PACK-FAIL', rfidTagId: 'IND-RFID-1002' });
  assert.equal(failRes.overallStatus, 'FAIL');
  assert.equal(failRes.checks.find((c) => c.id === 'TH-01').status, 'FAIL');
});

test('AIS-156 Am.5 BLE Security: catches vulnerable BMS and passes hardened BMS', () => {
  const vuln = JSON.parse(fs.readFileSync(path.join(samplesDir, 'ais156-ble-vulnerable.json'), 'utf8'));
  const vulnRes = auditBmsBleSecurity(vuln);
  assert.equal(vulnRes.overallStatus, 'FAIL');
  assert.equal(vulnRes.summary.failed, 5);
  assert.equal(vulnRes.riskScore, 100);

  const hardened = JSON.parse(fs.readFileSync(path.join(samplesDir, 'ais156-ble-hardened.json'), 'utf8'));
  const hardRes = auditBmsBleSecurity(hardened);
  assert.equal(hardRes.overallStatus, 'PASS');
  assert.equal(hardRes.riskScore, 0);
});

test('India-Edge ADAS: validates auto-rickshaw cut-in and catches premature AEB > 3.0s TTC', () => {
  const passCsv = fs.readFileSync(path.join(samplesDir, 'adas-auto-cutin-pass.csv'), 'utf8');
  const passRes = validateAdasScenario(passCsv, { scenarioName: 'Auto-CutIn' });
  assert.equal(passRes.overallStatus, 'PASS');
  assert.equal(passRes.metrics.collisionOccurred, false);
  assert.ok(passRes.metrics.firstAebTtcSec <= 3.0);

  // Premature AEB at TTC > 3.0s should fail AIS-162
  const prematureRows = [
    { timeSec: 0.0, egoSpeedKmh: 60, egoAccelMps2: 0, targetLongitudinalDistM: 70, targetLateralOffsetM: 0, targetSpeedKmh: 0, fcwActive: true, aebActive: false },
    { timeSec: 0.2, egoSpeedKmh: 60, egoAccelMps2: -6, targetLongitudinalDistM: 66.7, targetLateralOffsetM: 0, targetSpeedKmh: 0, fcwActive: true, aebActive: true },
    { timeSec: 0.4, egoSpeedKmh: 55, egoAccelMps2: -6, targetLongitudinalDistM: 63.5, targetLateralOffsetM: 0, targetSpeedKmh: 0, fcwActive: true, aebActive: true }
  ];
  const premRes = validateAdasScenario(prematureRows);
  assert.equal(premRes.overallStatus, 'FAIL');
  assert.equal(premRes.checks.find((c) => c.id === 'ADAS-162-01').status, 'FAIL');
});

test('AIS-173 AVAS DSP: verifies A-weighting, 1/3-octave bands, and 0.8%/km/h pitch shift on WAV buffers', () => {
  // IEC 61672 A-weighting at 1000 Hz is 0 dB (within +/- 0.1 dB)
  assert.ok(Math.abs(aWeightingDb(1000)) < 0.1);

  const wav10 = fs.readFileSync(path.join(samplesDir, 'avas-10kmh-pass.wav'));
  const wav20Pass = fs.readFileSync(path.join(samplesDir, 'avas-20kmh-pass.wav'));
  const wavRev = fs.readFileSync(path.join(samplesDir, 'avas-reverse-pass.wav'));
  const wav20Fail = fs.readFileSync(path.join(samplesDir, 'avas-20kmh-fail.wav'));

  const passRes = auditAvasCompliance([
    { speedKmh: 10, audio: wav10 },
    { speedKmh: 20, audio: wav20Pass },
    { speedKmh: 'reverse', audio: wavRev }
  ]);
  assert.equal(passRes.overallStatus, 'PASS');
  assert.ok(passRes.pitchShiftPctPerKmh >= 0.8);

  const failRes = auditAvasCompliance([
    { speedKmh: 10, audio: wav10 },
    { speedKmh: 20, audio: wav20Fail }
  ]);
  assert.equal(failRes.overallStatus, 'FAIL');
});

test('AIS-189/190 OTA SUMS: flags EoA & retest when type-approved AEBS parameters change', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(samplesDir, 'ais190-ota-manifest.json'), 'utf8'));
  const res = evaluateOtaUpdateImpact(manifest);
  assert.equal(res.overallStatus, 'PASS');
  assert.equal(res.requiresExtensionOfApproval, true);
  assert.equal(res.requiresReHomologationTest, true);
  assert.equal(res.rolloutDecision, 'HOLD_FOR_ARAI_ICAT_RETEST');
});

test('HTTP Server & SQLite Store: end-to-end API analysis, persistence, and dossier generation', async () => {
  const dbPath = path.join(tmpDir, 'test-pramaan.db');
  const { server } = createPramaanServer({ dbPath, samplesDir });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');

    const bleProfile = fs.readFileSync(path.join(samplesDir, 'ais156-ble-hardened.json'), 'utf8');
    const bleResp = await fetch(`${base}/api/analyze/ble`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: bleProfile })
    }).then((r) => r.json());
    assert.equal(bleResp.overallStatus, 'PASS');
    assert.ok(bleResp.saved.runUid.startsWith('PRM-'));

    const avasResp = await fetch(`${base}/api/analyze/avas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sampleMode: 'pass', vehicleModel: 'Test-EV' })
    }).then((r) => r.json());
    assert.equal(avasResp.overallStatus, 'PASS');

    const runsResp = await fetch(`${base}/api/runs`).then((r) => r.json());
    assert.equal(runsResp.runs.length, 2);

    const dossierHtml = await fetch(`${base}/api/dossier`).then((r) => r.text());
    assert.ok(dossierHtml.includes('ARAI / ICAT Pre-Homologation Dossier'));
    assert.ok(dossierHtml.includes('Test-EV'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
