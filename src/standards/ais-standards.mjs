/**
 * Indian Automotive Industry Standards (AIS) & Bharat NCAP compliance definitions.
 * Centralizes regulatory thresholds used across all PramaanAuto validation engines.
 */

export const AIS_STANDARDS = {
  AIS_156: {
    id: 'AIS-156 (Rev. 3 / Am. 5)',
    scope: 'L-Category EVs (2W, 3W, Quadricycles) & REESS Safety + BMS Cybersecurity',
    thermalWarningLeadTimeSec: 300, // Mandatory >= 5 minutes (300 s) early audio-visual warning before severe thermal event
    maxSafeCellDeltaV: 0.15, // Volts imbalance threshold during steady load
    maxSafeCellTempC: 60.0, // Critical upper cell temp threshold
    thermalRunawayRateCPerSec: 1.0, // dT/dt >= 1 C/s indicator for onset of thermal runaway
    overchargeCutoffMaxLatencySec: 5.0,
    requiredBmsTelemetryFields: ['packVoltageV', 'packCurrentA', 'maxCellTempC', 'minCellTempC', 'maxCellV', 'minCellV', 'socPct', 'warningActive'],
    bleSecurityChecks: [
      { id: 'BLE-01', clause: 'AIS-156 Am.5 §6.1', title: 'Authenticated Pairing & Bonding (No Just-Works on Critical Services)' },
      { id: 'BLE-02', clause: 'AIS-156 Am.5 §6.2', title: 'Encrypted Telemetry Characteristics (Prevent Passive SoC/Voltage Harvesting)' },
      { id: 'BLE-03', clause: 'AIS-156 Am.5 §6.3', title: 'Protected Control Commands (Block Unauthorized Contactor/Discharge Cutoff)' },
      { id: 'BLE-04', clause: 'AIS-156 Am.5 §6.4', title: 'Anti-Replay & Nonce/Session Freshness' },
      { id: 'BLE-05', clause: 'AIS-156 Am.5 §6.5', title: 'Signed Firmware / FOTA Flashing Gate' }
    ]
  },
  AIS_173: {
    id: 'AIS-173 (UN R138 Aligned)',
    scope: 'Acoustic Vehicle Alerting System (AVAS) for M & N Category EVs',
    overallMaxDbA: 75.0,
    speedBands: {
      10: { minDbA: 50.0, label: '10 km/h Forward' },
      20: { minDbA: 56.0, label: '20 km/h Forward' },
      reverse: { minDbA: 47.0, label: 'Reverse (~6 km/h)' }
    },
    // Standard 1/3-octave center frequencies from 160 Hz to 5000 Hz
    oneThirdOctaveCentersHz: [
      160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000
    ],
    // Representative minimum 1/3-octave band levels (dB(A)) at 10 km/h and 20 km/h
    bandMinDbA10: {
      160: 45, 200: 44, 250: 43, 315: 44, 400: 45, 500: 45, 630: 46, 800: 46,
      1000: 46, 1250: 46, 1600: 44, 2000: 42, 2500: 39, 3150: 36, 4000: 34, 5000: 31
    },
    bandMinDbA20: {
      160: 50, 200: 49, 250: 48, 315: 49, 400: 50, 500: 50, 630: 51, 800: 51,
      1000: 51, 1250: 51, 1600: 49, 2000: 47, 2500: 44, 3150: 41, 4000: 39, 5000: 36
    },
    minRequiredBands: 2,
    lowBandCeilingHz: 1600,
    minPitchShiftPctPerKmh: 0.8
  },
  AIS_162: {
    id: 'AIS-162 (AEBS) / AIS-186 (BSIS) / AIS-188 (LDWS)',
    scope: 'Commercial Vehicle (M2, M3, N2, N3) & Bharat NCAP 2.0 Active Safety',
    aebEarliestActivationTtcSec: 3.0, // AEB braking phase must NOT initiate before TTC <= 3.0 s
    minFcwLeadBeforeAebSec: 0.8, // Collision warning must precede AEB intervention
    minPeakDecelMps2: 5.0,
    maxLaneDriftWarnOffsetM: 0.3, // AIS-188 LDWS warning before crossing > 0.3 m outside lane edge
    bsisMaxLongitudinalRangeM: 30.0, // AIS-186 blind spot cyclist/2W monitoring zone
    bsisLateralZoneWidthM: 4.25
  },
  AIS_189_190: {
    id: 'AIS-189 (CSMS) & AIS-190 (SUMS / OTA)',
    scope: 'Vehicle Cybersecurity & Over-the-Air Software Update Management',
    safetyCriticalDomains: ['BMS', 'AEBS', 'STEERING', 'BRAKING', 'AVAS', 'POWERTRAIN_TORQUE']
  }
};
