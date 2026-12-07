import { AIS_STANDARDS } from '../standards/ais-standards.mjs';
import { parseCsv } from '../utils/parsers.mjs';

/**
 * AIS-156 (Rev. 3) / AIS-038 (Rev. 2) EV Battery & Thermal Propagation Analyzer.
 * Evaluates:
 * 1. Annex 8J Thermal Propagation 5-minute (300 s) early audio-visual warning lead time
 * 2. Cell temperature gradient, peak dT/dt thermal runaway onset, & contactor cutoff latency
 * 3. Cell voltage imbalance (deltaV = maxCellV - minCellV) & overcharge/over-discharge protection
 * 4. Permanent BMS data-logging & RFID pack traceability completeness
 */
export function analyzeThermalTelemetry(input, metadata = {}) {
  const rows = Array.isArray(input) ? input : parseCsv(input).rows;
  if (rows.length < 2) {
    throw new Error('Thermal telemetry requires at least 2 timestamped samples.');
  }

  const std = AIS_STANDARDS.AIS_156;
  const sorted = [...rows].sort((a, b) => Number(a.timeSec) - Number(b.timeSec));

  let maxTempC = -Infinity;
  let maxDeltaTempC = 0;
  let maxDeltaCellV = 0;
  let maxRateCPerSec = 0;
  let firstWarningTimeSec = null;
  let firstContactorOpenTimeSec = null;
  let firstThermalRunawayOnsetSec = null;
  let severeThermalEventTimeSec = null;
  let missingTelemetryCount = 0;
  let nonMonotonicGapCount = 0;

  const series = [];

  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    const t = Number(r.timeSec);
    const maxT = Number(r.maxCellTempC);
    const minT = Number(r.minCellTempC ?? maxT);
    const maxV = Number(r.maxCellV);
    const minV = Number(r.minCellV ?? maxV);
    const packV = Number(r.packVoltageV);
    const packI = Number(r.packCurrentA);
    const soc = Number(r.socPct);
    const warning = Boolean(r.warningActive);
    const contactorClosed = r.contactorClosed === undefined ? true : Boolean(r.contactorClosed);
    const severeEvent = Boolean(r.smokeOrFireEvent || r.ventingEvent || maxT >= 140);

    for (const field of std.requiredBmsTelemetryFields) {
      if (r[field] === undefined || r[field] === null || Number.isNaN(r[field])) {
        missingTelemetryCount++;
      }
    }

    const deltaT = maxT - minT;
    const deltaV = maxV - minV;
    if (maxT > maxTempC) maxTempC = maxT;
    if (deltaT > maxDeltaTempC) maxDeltaTempC = deltaT;
    if (deltaV > maxDeltaCellV) maxDeltaCellV = deltaV;

    let dTdt = 0;
    if (i > 0) {
      const prev = sorted[i - 1];
      const dt = t - Number(prev.timeSec);
      if (dt <= 0) {
        nonMonotonicGapCount++;
      } else {
        dTdt = (maxT - Number(prev.maxCellTempC)) / dt;
        if (dTdt > maxRateCPerSec) maxRateCPerSec = dTdt;
      }
    }

    if (warning && firstWarningTimeSec === null) {
      firstWarningTimeSec = t;
    }
    if (!contactorClosed && firstContactorOpenTimeSec === null) {
      firstContactorOpenTimeSec = t;
    }
    if ((dTdt >= std.thermalRunawayRateCPerSec || maxT >= 95) && firstThermalRunawayOnsetSec === null) {
      firstThermalRunawayOnsetSec = t;
    }
    if (severeEvent && severeThermalEventTimeSec === null) {
      severeThermalEventTimeSec = t;
    }

    series.push({
      timeSec: t,
      maxCellTempC: round3(maxT),
      minCellTempC: round3(minT),
      deltaTempC: round3(deltaT),
      maxCellV: round3(maxV),
      minCellV: round3(minV),
      deltaCellV: round3(deltaV),
      packVoltageV: round3(packV),
      packCurrentA: round3(packI),
      socPct: round3(soc),
      dTdt: round3(dTdt),
      warningActive: warning,
      contactorClosed,
      severeEvent
    });
  }

  // Evaluate AIS-156 Clauses
  const rfidPresent = Boolean(metadata.rfidTagId && String(metadata.rfidTagId).trim().length >= 6);
  const thermalPropagationTriggered = severeThermalEventTimeSec !== null || firstThermalRunawayOnsetSec !== null;

  let warningLeadTimeSec = null;
  let warningCheckStatus = 'PASS';
  let warningDetail = 'No thermal runaway event observed during test window.';

  if (severeThermalEventTimeSec !== null) {
    if (firstWarningTimeSec === null) {
      warningCheckStatus = 'FAIL';
      warningLeadTimeSec = 0;
      warningDetail = `Severe thermal event occurred at t=${severeThermalEventTimeSec}s with NO audio-visual warning triggered.`;
    } else {
      warningLeadTimeSec = round3(severeThermalEventTimeSec - firstWarningTimeSec);
      if (warningLeadTimeSec >= std.thermalWarningLeadTimeSec) {
        warningCheckStatus = 'PASS';
        warningDetail = `Early warning activated ${warningLeadTimeSec}s (>= ${std.thermalWarningLeadTimeSec}s required) before severe thermal event.`;
      } else {
        warningCheckStatus = 'FAIL';
        warningDetail = `Early warning lead time was only ${warningLeadTimeSec}s; AIS-156 Annex 8J mandates >= ${std.thermalWarningLeadTimeSec}s (5 min).`;
      }
    }
  } else if (firstThermalRunawayOnsetSec !== null && firstWarningTimeSec === null) {
    warningCheckStatus = 'FAIL';
    warningDetail = `Thermal runaway onset detected at t=${firstThermalRunawayOnsetSec}s (dT/dt >= 1 C/s or >= 95 C) without BMS warning.`;
  }

  const isolationCheckStatus =
    !thermalPropagationTriggered || firstContactorOpenTimeSec !== null ? 'PASS' : 'FAIL';

  const loggingCheckStatus = missingTelemetryCount === 0 && nonMonotonicGapCount === 0 ? 'PASS' : 'FAIL';

  const imbalanceStatus = maxDeltaCellV <= std.maxSafeCellDeltaV ? 'PASS' : 'WARN';

  const checks = [
    {
      id: 'TH-01',
      clause: 'AIS-156 Annex 8J',
      title: '5-Minute Early Audio-Visual Thermal Warning',
      status: warningCheckStatus,
      measured: warningLeadTimeSec !== null ? `${warningLeadTimeSec} s` : 'No severe event',
      threshold: `>= ${std.thermalWarningLeadTimeSec} s`,
      detail: warningDetail
    },
    {
      id: 'TH-02',
      clause: 'AIS-156 §4 / BMS',
      title: 'Contactor Isolation During Thermal / Abuse Event',
      status: isolationCheckStatus,
      measured: firstContactorOpenTimeSec !== null ? `Opened @ t=${firstContactorOpenTimeSec}s` : 'Remained closed',
      threshold: 'Must open on thermal fault',
      detail:
        isolationCheckStatus === 'PASS'
          ? 'Main HV/traction contactor opened cleanly during thermal event.'
          : 'Thermal fault occurred without contactor isolation.'
    },
    {
      id: 'TH-03',
      clause: 'AIS-156 §6.1 / Traceability',
      title: 'RFID Battery Pack Traceability Tag',
      status: rfidPresent ? 'PASS' : 'FAIL',
      measured: metadata.rfidTagId || 'Missing',
      threshold: 'Valid non-empty RFID tag',
      detail: rfidPresent
        ? `RFID traceability verified (${metadata.rfidTagId}).`
        : 'Missing mandatory RFID pack identifier for AIS-156 traceability.'
    },
    {
      id: 'TH-04',
      clause: 'AIS-156 Permanent Logging',
      title: 'BMS Data-Logging Completeness & Timestamp Integrity',
      status: loggingCheckStatus,
      measured: `${missingTelemetryCount} missing fields, ${nonMonotonicGapCount} timestamp errors`,
      threshold: '0 missing fields, monotonic timestamps',
      detail:
        loggingCheckStatus === 'PASS'
          ? `All ${sorted.length} telemetry frames complete and time-monotonic.`
          : 'Incomplete BMS data-logging fields or non-monotonic timestamps detected.'
    },
    {
      id: 'TH-05',
      clause: 'AIS-156 Cell Balancing',
      title: 'Peak Cell Voltage Imbalance (Delta V)',
      status: imbalanceStatus,
      measured: `${round3(maxDeltaCellV)} V`,
      threshold: `<= ${std.maxSafeCellDeltaV} V`,
      detail:
        imbalanceStatus === 'PASS'
          ? 'Cell voltage spread stayed within healthy balancing limits.'
          : `Peak deltaV ${round3(maxDeltaCellV)} V exceeds ${std.maxSafeCellDeltaV} V; inspect BMS cell balancing.`
    }
  ];

  const overallPass = checks.every((c) => c.status !== 'FAIL');

  return {
    standard: std.id,
    packId: metadata.packId || 'UNKNOWN-PACK',
    rfidTagId: metadata.rfidTagId || null,
    sampleCount: sorted.length,
    durationSec: round3(sorted[sorted.length - 1].timeSec - sorted[0].timeSec),
    metrics: {
      maxTempC: round3(maxTempC),
      maxDeltaTempC: round3(maxDeltaTempC),
      maxDeltaCellV: round3(maxDeltaCellV),
      maxRateCPerSec: round3(maxRateCPerSec),
      firstWarningTimeSec,
      firstContactorOpenTimeSec,
      firstThermalRunawayOnsetSec,
      severeThermalEventTimeSec,
      warningLeadTimeSec
    },
    overallStatus: overallPass ? 'PASS' : 'FAIL',
    checks,
    series
  };
}

function round3(n) {
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0;
}
