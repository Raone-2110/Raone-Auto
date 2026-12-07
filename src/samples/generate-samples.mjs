import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeWav16 } from '../utils/parsers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES_DIR = path.resolve(__dirname, '../../samples');

/**
 * Generates realistic Indian automotive test datasets (CSV, JSON, and real 16-bit PCM WAV files)
 * covering both PASS and FAIL scenarios for every PramaanAuto engine.
 */
export function generateAllSamples(targetDir = SAMPLES_DIR) {
  fs.mkdirSync(targetDir, { recursive: true });

  // 1. AIS-156 Thermal Propagation CSV (PASS: 340s early warning before venting/smoke)
  const thermalPassRows = [
    'timeSec,packVoltageV,packCurrentA,maxCellTempC,minCellTempC,maxCellV,minCellV,socPct,warningActive,contactorClosed,smokeOrFireEvent'
  ];
  for (let t = 0; t <= 420; t += 10) {
    const nailPenetration = t >= 40;
    const maxT = t < 40 ? 34.2 : t < 60 ? 34.2 + (t - 40) * 1.4 : 62.2 + (t - 60) * 0.24;
    const minT = 33.8 + Math.min(4, t * 0.01);
    const maxV = t < 40 ? 3.92 : Math.max(3.65, 3.92 - (t - 40) * 0.0005);
    const minV = t < 40 ? 3.91 : Math.max(3.58, 3.91 - (t - 40) * 0.0006);
    const warning = t >= 50; // Warning at t=50s
    const contactor = t < 55; // Contactor opens at t=55s
    const severe = t >= 400; // Venting/smoke at t=400s -> 350s lead time (>= 300s required!)
    thermalPassRows.push(
      `${t},${(maxV * 16).toFixed(2)},${contactor ? -42.5 : 0},${maxT.toFixed(2)},${minT.toFixed(2)},${maxV.toFixed(3)},${minV.toFixed(3)},78.4,${warning},${contactor},${severe}`
    );
  }
  fs.writeFileSync(path.join(targetDir, 'ais156-thermal-pass.csv'), thermalPassRows.join('\n'));

  // 2. AIS-156 Thermal Propagation CSV (FAIL: late warning only 90s before thermal event)
  const thermalFailRows = [
    'timeSec,packVoltageV,packCurrentA,maxCellTempC,minCellTempC,maxCellV,minCellV,socPct,warningActive,contactorClosed,smokeOrFireEvent'
  ];
  for (let t = 0; t <= 240; t += 10) {
    const maxT = t < 30 ? 35.0 : 35.0 + (t - 30) * 0.65;
    const minT = 34.0 + Math.min(3, t * 0.01);
    const warning = t >= 120; // Late warning @ t=120s
    const contactor = t < 150;
    const severe = t >= 210; // Severe event @ t=210s -> only 90s warning (< 300s!)
    thermalFailRows.push(
      `${t},58.4,${contactor ? -65.0 : 0},${maxT.toFixed(2)},${minT.toFixed(2)},3.88,3.62,64.0,${warning},${contactor},${severe}`
    );
  }
  fs.writeFileSync(path.join(targetDir, 'ais156-thermal-fail.csv'), thermalFailRows.join('\n'));

  // 3. AIS-156 Am.5 BLE Cybersecurity Profiles (Vulnerable vs Hardened)
  const bleVuln = {
    deviceName: 'BharatScoot-BMS-L2-Proto',
    bleAddress: 'A4:C1:38:9E:12:44',
    firmwareVersion: 'v1.4.2-ble',
    antiReplayNonce: false,
    sessionRollingCounter: false,
    pairing: {
      ioCapability: 'NoInputNoOutput',
      mitmProtection: false,
      leSecureConnections: false,
      staticOrDefaultPin: true
    },
    fota: {
      signedFirmwareRequired: false,
      secureBootEnabled: false,
      rollbackProtection: false
    },
    gattServices: [
      {
        uuid: '0x1819',
        name: 'BMS Telemetry Service',
        characteristics: [
          { uuid: '0x2A19', name: 'Pack_SoC_Voltage', category: 'telemetry', properties: ['read', 'notify'], encrypted: false },
          { uuid: '0xFF01', name: 'Cell_Temps_Array', category: 'telemetry', properties: ['read', 'notify'], encrypted: false }
        ]
      },
      {
        uuid: '0xFF10',
        name: 'BMS Control Service',
        characteristics: [
          { uuid: '0xFF11', name: 'Discharge_Contactor_Cutoff', category: 'control', properties: ['write_without_response'], encrypted: false, authenticated: false, signedCommand: false }
        ]
      }
    ],
    packetTrace: [
      { seq: 1, type: 'TELEMETRY', char: 'Pack_SoC_Voltage', authenticated: false, encrypted: false, accepted: true },
      { seq: 2, type: 'COMMAND', command: 'CUTOFF_DISCHARGE_MOSFET', authenticated: false, isReplay: false, accepted: true },
      { seq: 3, type: 'COMMAND', command: 'CUTOFF_DISCHARGE_MOSFET', authenticated: false, isReplay: true, accepted: true }
    ]
  };
  fs.writeFileSync(path.join(targetDir, 'ais156-ble-vulnerable.json'), JSON.stringify(bleVuln, null, 2));

  const bleHardened = {
    deviceName: 'BharatScoot-BMS-L2-Prod',
    bleAddress: 'A4:C1:38:9E:12:99',
    firmwareVersion: 'v2.1.0-ais156-am5',
    antiReplayNonce: true,
    sessionRollingCounter: true,
    pairing: {
      ioCapability: 'DisplayYesNo',
      mitmProtection: true,
      leSecureConnections: true,
      staticOrDefaultPin: false
    },
    fota: {
      signedFirmwareRequired: true,
      signatureAlgorithm: 'ECDSA-P256',
      secureBootEnabled: true,
      rollbackProtection: true
    },
    gattServices: [
      {
        uuid: '0x1819',
        name: 'BMS Telemetry Service',
        characteristics: [
          { uuid: '0x2A19', name: 'Pack_SoC_Voltage', category: 'telemetry', properties: ['read', 'notify'], encrypted: true },
          { uuid: '0xFF01', name: 'Cell_Temps_Array', category: 'telemetry', properties: ['read', 'notify'], encrypted: true }
        ]
      },
      {
        uuid: '0xFF10',
        name: 'BMS Control Service',
        characteristics: [
          { uuid: '0xFF11', name: 'Discharge_Contactor_Cutoff', category: 'control', properties: ['write'], encrypted: true, authenticated: true, signedCommand: true }
        ]
      }
    ],
    packetTrace: [
      { seq: 1, type: 'TELEMETRY', char: 'Pack_SoC_Voltage', authenticated: true, encrypted: true, accepted: true },
      { seq: 2, type: 'COMMAND', command: 'CUTOFF_DISCHARGE_MOSFET', authenticated: false, isReplay: false, accepted: false },
      { seq: 3, type: 'COMMAND', command: 'CUTOFF_DISCHARGE_MOSFET', authenticated: true, isReplay: true, accepted: false }
    ]
  };
  fs.writeFileSync(path.join(targetDir, 'ais156-ble-hardened.json'), JSON.stringify(bleHardened, null, 2));

  // 4. India-Edge ADAS Scenario CSVs (Auto-rickshaw cut-in PASS vs premature/collision FAIL)
  const adasPassRows = [
    'timeSec,scenarioType,targetType,egoSpeedKmh,egoAccelMps2,targetLongitudinalDistM,targetLateralOffsetM,targetSpeedKmh,inEgoPath,laneOffsetM,fcwActive,aebActive,bsisWarning,ldwWarning'
  ];
  let dist = 56.0;
  let speedKmh = 60.0;
  for (let step = 0; step <= 60; step++) {
    const t = step * 0.1;
    // Auto-rickshaw cuts in from right (lat 2.4m -> 0.2m) between t=0.5s and t=1.5s moving at 18 km/h
    const targetLat = t < 0.5 ? 2.4 : t < 1.5 ? 2.4 - (t - 0.5) * 2.2 : 0.2;
    const inPath = Math.abs(targetLat) <= 1.4;
    const targetSpeed = 18.0;
    const relV = (speedKmh - targetSpeed) / 3.6;
    const ttc = inPath && relV > 0.2 ? dist / relV : 99;
    const fcw = inPath && ttc <= 3.1;
    const aeb = inPath && ttc <= 2.1;
    const accel = aeb ? -7.2 : 0.0;
    adasPassRows.push(
      `${t.toFixed(1)},AIS-162_AUTO_CUTIN,auto_rickshaw,${speedKmh.toFixed(2)},${accel.toFixed(2)},${Math.max(1.8, dist).toFixed(2)},${targetLat.toFixed(2)},${targetSpeed.toFixed(1)},${inPath},0.05,${fcw},${aeb},false,false`
    );
    speedKmh = Math.max(targetSpeed, speedKmh + accel * 0.1 * 3.6);
    dist = Math.max(1.8, dist - ((speedKmh - targetSpeed) / 3.6) * 0.1);
  }
  fs.writeFileSync(path.join(targetDir, 'adas-auto-cutin-pass.csv'), adasPassRows.join('\n'));

  // 5. Real WAV Audio Samples for AIS-173 AVAS
  // Pass sample: 10 km/h (500 Hz + 2500 Hz harmonic chord ~58 dBA) & 20 km/h (560 Hz + 2800 Hz ~63 dBA -> 1.2%/km/h shift!)
  const wav10Pass = synthesizeAvasTone({
    sampleRate: 16000,
    durationSec: 2.0,
    tones: [
      { freqHz: 500, amp: 0.015 },
      { freqHz: 2500, amp: 0.012 }
    ]
  });
  const wav20Pass = synthesizeAvasTone({
    sampleRate: 16000,
    durationSec: 2.0,
    tones: [
      { freqHz: 560, amp: 0.028 },
      { freqHz: 2800, amp: 0.022 }
    ]
  });
  const wavRevPass = synthesizeAvasTone({
    sampleRate: 16000,
    durationSec: 2.0,
    tones: [
      { freqHz: 630, amp: 0.011 },
      { freqHz: 2000, amp: 0.008 }
    ]
  });
  // Fail sample at 20 km/h: no pitch shift (stays 500 Hz) and low amplitude (<56 dBA)
  const wav20Fail = synthesizeAvasTone({
    sampleRate: 16000,
    durationSec: 2.0,
    tones: [
      { freqHz: 500, amp: 0.004 }
    ]
  });

  fs.writeFileSync(path.join(targetDir, 'avas-10kmh-pass.wav'), wav10Pass);
  fs.writeFileSync(path.join(targetDir, 'avas-20kmh-pass.wav'), wav20Pass);
  fs.writeFileSync(path.join(targetDir, 'avas-reverse-pass.wav'), wavRevPass);
  fs.writeFileSync(path.join(targetDir, 'avas-20kmh-fail.wav'), wav20Fail);

  // 6. AIS-189/190 OTA SUMS Manifest
  const otaManifest = {
    campaignId: 'OTA-2026-IND-042',
    vehiclePlatform: 'Shakti-eBus 12m (M3)',
    tacReference: 'ARAI/CMVR/TAC-2026-8812',
    security: {
      safeParkPrecondition: true,
      atomicRollbackSupported: true,
      manifestSigned: true,
      taraCompleted: true
    },
    changedModules: [
      {
        ecuName: 'AEBS_RADAR_CTRL',
        domain: 'AEBS',
        fromVersion: '3.1.0',
        toVersion: '3.2.4',
        rxswinBefore: 'IN-AEBS-0310',
        rxswinAfter: 'IN-AEBS-0324',
        affectsTypeApprovedParameters: true,
        changeSummary: 'Tuned auto-rickshaw cut-in TTC threshold from 2.4s to 2.1s under AIS-162.'
      },
      {
        ecuName: 'INFOTAINMENT_IVI',
        domain: 'HMI',
        fromVersion: '5.0.1',
        toVersion: '5.0.2',
        rxswinBefore: 'IN-IVI-0501',
        rxswinAfter: 'IN-IVI-0501',
        affectsTypeApprovedParameters: false,
        changeSummary: 'Hindi/Marathi cluster translation strings update.'
      }
    ]
  };
  fs.writeFileSync(path.join(targetDir, 'ais190-ota-manifest.json'), JSON.stringify(otaManifest, null, 2));

  return targetDir;
}

function synthesizeAvasTone({ sampleRate = 16000, durationSec = 2.0, tones = [] }) {
  const n = Math.floor(sampleRate * durationSec);
  const samples = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    let val = 0;
    for (const tone of tones) {
      val += tone.amp * Math.sin(2 * Math.PI * tone.freqHz * t);
    }
    samples[i] = val;
  }
  return encodeWav16(samples, sampleRate);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = generateAllSamples();
  console.log(`Generated PramaanAuto Indian automotive test samples in: ${dir}`);
}
