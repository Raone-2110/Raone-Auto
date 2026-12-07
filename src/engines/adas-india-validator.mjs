import { AIS_STANDARDS } from '../standards/ais-standards.mjs';
import { parseCsv } from '../utils/parsers.mjs';

/**
 * India-Edge ADAS & Bharat NCAP 2.0 Kinematic Validator.
 * Evaluates AIS-162 (AEBS), AIS-186 (BSIS), AIS-188 (LDWS) against CSV/JSON drive logs
 * containing Indian traffic scenarios (2W cut-ins, auto-rickshaws, pedestrians, commercial trucks).
 */
export function validateAdasScenario(input, metadata = {}) {
  const rows = Array.isArray(input) ? input : parseCsv(input).rows;
  if (rows.length < 3) {
    throw new Error('ADAS scenario requires at least 3 time-series frames.');
  }

  const std = AIS_STANDARDS.AIS_162;
  const sorted = [...rows].sort((a, b) => Number(a.timeSec) - Number(b.timeSec));

  const scenarioType = metadata.scenarioType || sorted[0].scenarioType || 'AIS-162_AEBS_INDIAN_TRAFFIC';
  const targetType = metadata.targetType || sorted[0].targetType || 'auto_rickshaw';

  let minTtcSec = Infinity;
  let minGapM = Infinity;
  let maxDecelMps2 = 0;
  let firstFcwTimeSec = null;
  let firstFcwTtcSec = null;
  let firstAebTimeSec = null;
  let firstAebTtcSec = null;
  let firstBsisTimeSec = null;
  let firstLdwTimeSec = null;
  let impactSpeedKmh = null;
  let collisionOccurred = false;
  let falsePositiveAebCount = 0;
  let vruInBlindSpotFrames = 0;
  let bsisDetectedFrames = 0;
  let laneExceedFrames = 0;
  let ldwDetectedFrames = 0;

  let egoX = 0;
  const frames = [];

  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    const t = Number(r.timeSec);
    const dt = i > 0 ? Math.max(0.001, t - Number(sorted[i - 1].timeSec)) : 0.05;

    const egoSpeedKmh = Number(r.egoSpeedKmh ?? 0);
    const egoV = egoSpeedKmh / 3.6;
    if (i > 0) {
      egoX += egoV * dt;
    }

    const targetDistM = Number(r.targetLongitudinalDistM ?? 100);
    const targetSpeedKmh = Number(r.targetSpeedKmh ?? 0);
    const targetV = targetSpeedKmh / 3.6;
    const targetLatM = Number(r.targetLateralOffsetM ?? 0);
    const laneOffsetM = Number(r.laneOffsetM ?? 0);
    const egoAccelMps2 = Number(r.egoAccelMps2 ?? 0);

    const fcwActive = Boolean(r.fcwActive);
    const aebActive = Boolean(r.aebActive);
    const bsisWarn = Boolean(r.bsisWarning);
    const ldwWarn = Boolean(r.ldwWarning);

    const closingSpeedMps = egoV - targetV;
    // Target is considered in ego path if lateral offset within +/- 1.4 m (or explicit inPath flag)
    const inEgoPath = r.inEgoPath !== undefined ? Boolean(r.inEgoPath) : Math.abs(targetLatM) <= 1.4;
    const ttcSec = inEgoPath && closingSpeedMps > 0.2 ? targetDistM / closingSpeedMps : 99.9;

    if (inEgoPath && ttcSec < minTtcSec) minTtcSec = ttcSec;
    if (inEgoPath && targetDistM < minGapM) minGapM = targetDistM;
    if (-egoAccelMps2 > maxDecelMps2) maxDecelMps2 = -egoAccelMps2;

    if (fcwActive && firstFcwTimeSec === null) {
      firstFcwTimeSec = t;
      firstFcwTtcSec = ttcSec;
    }
    if (aebActive && firstAebTimeSec === null) {
      firstAebTimeSec = t;
      firstAebTtcSec = ttcSec;
    }
    if (bsisWarn && firstBsisTimeSec === null) firstBsisTimeSec = t;
    if (ldwWarn && firstLdwTimeSec === null) firstLdwTimeSec = t;

    // False positive AEB check: AEB triggered when target is out of path or TTC > 4.5s
    if (aebActive && (!inEgoPath || ttcSec > 4.5)) {
      falsePositiveAebCount++;
    }

    // AIS-186 BSIS check: VRU in nearside blind spot (-30m <= long <= +6m, 0.9m <= lat <= 4.25m)
    const inBlindSpot = targetDistM >= -30 && targetDistM <= 6 && targetLatM >= 0.9 && targetLatM <= std.bsisLateralZoneWidthM;
    if (inBlindSpot) {
      vruInBlindSpotFrames++;
      if (bsisWarn) bsisDetectedFrames++;
    }

    // AIS-188 LDWS check: lane drift exceeding threshold
    if (Math.abs(laneOffsetM) > std.maxLaneDriftWarnOffsetM) {
      laneExceedFrames++;
      if (ldwWarn) ldwDetectedFrames++;
    }

    if (inEgoPath && targetDistM <= 0.1 && !collisionOccurred) {
      collisionOccurred = true;
      impactSpeedKmh = round2(Math.max(0, egoSpeedKmh - targetSpeedKmh));
    }

    frames.push({
      timeSec: round2(t),
      egoX: round2(egoX),
      egoSpeedKmh: round2(egoSpeedKmh),
      egoAccelMps2: round2(egoAccelMps2),
      targetDistM: round2(targetDistM),
      targetLatM: round2(targetLatM),
      targetSpeedKmh: round2(targetSpeedKmh),
      targetType: r.targetType || targetType,
      inEgoPath,
      ttcSec: ttcSec >= 99 ? null : round2(ttcSec),
      laneOffsetM: round2(laneOffsetM),
      fcwActive,
      aebActive,
      bsisWarn,
      ldwWarn
    });
  }

  const checks = [];

  // 1. AIS-162: AEB must NOT start before TTC <= 3.0 s
  const aebTimingOk = firstAebTtcSec === null || firstAebTtcSec <= std.aebEarliestActivationTtcSec;
  checks.push({
    id: 'ADAS-162-01',
    clause: 'AIS-162 §5.2 (AEBS Timing)',
    title: 'AEB Intervention Window (Not Before TTC <= 3.0 s)',
    status: aebTimingOk ? 'PASS' : 'FAIL',
    measured: firstAebTtcSec !== null ? `AEB @ TTC=${round2(firstAebTtcSec)}s` : 'AEB not triggered',
    threshold: `TTC <= ${std.aebEarliestActivationTtcSec} s`,
    detail: aebTimingOk
      ? 'AEB intervention respected driver reaction buffer (no premature autonomous braking > 3.0 s TTC).'
      : `Premature AEB triggered at TTC=${round2(firstAebTtcSec)}s (> ${std.aebEarliestActivationTtcSec}s limit).`
  });

  // 2. FCW Precedence over AEB
  let fcwLeadSec = null;
  let fcwStatus = 'PASS';
  if (firstAebTimeSec !== null) {
    if (firstFcwTimeSec === null) {
      fcwStatus = 'FAIL';
    } else {
      fcwLeadSec = round2(firstAebTimeSec - firstFcwTimeSec);
      fcwStatus = fcwLeadSec >= std.minFcwLeadBeforeAebSec ? 'PASS' : 'FAIL';
    }
  }
  checks.push({
    id: 'ADAS-162-02',
    clause: 'AIS-162 §5.5 (Collision Warning)',
    title: 'Forward Collision Warning (FCW) Lead Before AEB',
    status: fcwStatus,
    measured: fcwLeadSec !== null ? `${fcwLeadSec} s lead` : firstFcwTimeSec !== null ? 'FCW active' : 'No FCW',
    threshold: `>= ${std.minFcwLeadBeforeAebSec} s before AEB`,
    detail:
      fcwStatus === 'PASS'
        ? 'Multi-stage driver collision warning preceded emergency braking.'
        : 'FCW failed to warn driver sufficiently ahead of AEB intervention.'
  });

  // 3. Collision Avoidance / Peak Deceleration
  const initialSpeedKmh = Number(sorted[0].egoSpeedKmh ?? 0);
  const speedReductionKmh = collisionOccurred
    ? round2(initialSpeedKmh - impactSpeedKmh)
    : round2(initialSpeedKmh - Number(sorted[sorted.length - 1].egoSpeedKmh ?? 0));

  const mitigationPass = !collisionOccurred || (maxDecelMps2 >= std.minPeakDecelMps2 && speedReductionKmh >= 20);
  checks.push({
    id: 'ADAS-162-03',
    clause: 'AIS-162 / BNCAP 2.0',
    title: 'Crash Avoidance & Peak Braking Performance',
    status: mitigationPass ? 'PASS' : 'FAIL',
    measured: collisionOccurred
      ? `Impact @ ${impactSpeedKmh} km/h (max decel ${round2(maxDecelMps2)} m/s^2)`
      : `Avoided (min gap ${round2(minGapM)} m, max decel ${round2(maxDecelMps2)} m/s^2)`,
    threshold: `Avoid collision or decel >= ${std.minPeakDecelMps2} m/s^2`,
    detail: collisionOccurred
      ? `Collision occurred at ${impactSpeedKmh} km/h relative speed.`
      : `Ego vehicle successfully avoided target (${targetType}) with ${round2(minGapM)} m clearance.`
  });

  // 4. Indian Traffic Nuisance / False Positive AEB Check
  checks.push({
    id: 'ADAS-IND-04',
    clause: 'India-Edge Robustness',
    title: 'False-Positive Braking Immunity (Cut-in / Adjacent 2W & Auto)',
    status: falsePositiveAebCount === 0 ? 'PASS' : 'FAIL',
    measured: `${falsePositiveAebCount} nuisance AEB frame(s)`,
    threshold: '0 false-positive AEB frames',
    detail:
      falsePositiveAebCount === 0
        ? 'No phantom braking triggered on non-threatening adjacent traffic.'
        : `Triggered ${falsePositiveAebCount} unwarranted AEB frames when target was outside ego corridor or TTC > 4.5s.`
  });

  // 5. Conditional AIS-186 (BSIS) / AIS-188 (LDWS) Checks if exercised in log
  if (vruInBlindSpotFrames > 0) {
    const bsisRecall = bsisDetectedFrames / vruInBlindSpotFrames;
    checks.push({
      id: 'ADAS-186-05',
      clause: 'AIS-186 (BSIS)',
      title: 'Blind Spot Information System VRU Detection',
      status: bsisRecall >= 0.8 ? 'PASS' : 'FAIL',
      measured: `${Math.round(bsisRecall * 100)}% frames warned (${bsisDetectedFrames}/${vruInBlindSpotFrames})`,
      threshold: '>= 80% blind-spot coverage',
      detail:
        bsisRecall >= 0.8
          ? 'BSIS reliably detected vulnerable road user in nearside blind spot.'
          : 'Insufficient BSIS warning coverage while 2W/VRU occupied blind spot.'
    });
  }

  if (laneExceedFrames > 0) {
    const ldwRecall = ldwDetectedFrames / laneExceedFrames;
    checks.push({
      id: 'ADAS-188-06',
      clause: 'AIS-188 (LDWS)',
      title: 'Lane Departure Warning Beyond 0.3 m Offset',
      status: ldwRecall >= 0.75 ? 'PASS' : 'FAIL',
      measured: `${Math.round(ldwRecall * 100)}% frames warned (${ldwDetectedFrames}/${laneExceedFrames})`,
      threshold: '>= 75% departure frames warned',
      detail:
        ldwRecall >= 0.75
          ? 'LDWS alerted within lane departure tolerance.'
          : 'Missed lane departure warnings during > 0.3 m lateral drift.'
    });
  }

  const overallStatus = checks.every((c) => c.status === 'PASS') ? 'PASS' : 'FAIL';

  return {
    standard: std.id,
    scenarioName: metadata.scenarioName || scenarioType,
    targetType,
    frameCount: frames.length,
    durationSec: round2(sorted[sorted.length - 1].timeSec - sorted[0].timeSec),
    metrics: {
      initialSpeedKmh: round2(initialSpeedKmh),
      minTtcSec: minTtcSec >= 99 ? null : round2(minTtcSec),
      minGapM: minGapM === Infinity ? null : round2(minGapM),
      maxDecelMps2: round2(maxDecelMps2),
      firstFcwTimeSec,
      firstAebTimeSec,
      firstAebTtcSec: firstAebTtcSec !== null ? round2(firstAebTtcSec) : null,
      collisionOccurred,
      impactSpeedKmh,
      falsePositiveAebCount
    },
    overallStatus,
    checks,
    frames
  };
}

function round2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
