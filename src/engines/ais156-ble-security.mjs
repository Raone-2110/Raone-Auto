import { AIS_STANDARDS } from '../standards/ais-standards.mjs';

/**
 * AIS-156 Amendment No. 5: EV BMS Wireless (BLE / Bluetooth Classic) Cybersecurity Auditor.
 * Evaluates GATT service manifests, pairing configs, and captured wireless/packet traces
 * against unauthorized pairing, telemetry harvesting, command injection, replay/MitM, and unsigned OTA.
 */
export function auditBmsBleSecurity(profile) {
  if (!profile || typeof profile !== 'object') {
    throw new Error('BLE security profile JSON object is required.');
  }

  const std = AIS_STANDARDS.AIS_156;
  const gattServices = Array.isArray(profile.gattServices) ? profile.gattServices : [];
  const packetTrace = Array.isArray(profile.packetTrace) ? profile.packetTrace : [];
  const pairing = profile.pairing || {};
  const fota = profile.fota || {};

  const findings = [];
  let riskScore = 0;

  // 1. Pairing & Bonding Assessment (BLE-01)
  const ioCap = String(pairing.ioCapability || 'NoInputNoOutput');
  const mitmProtection = Boolean(pairing.mitmProtection);
  const leSecureConnections = Boolean(pairing.leSecureConnections);
  const hardcodedPin = Boolean(pairing.staticOrDefaultPin);
  const pairingPass = mitmProtection && leSecureConnections && !hardcodedPin && ioCap !== 'NoInputNoOutput';

  if (!pairingPass) riskScore += 25;
  findings.push({
    id: 'BLE-01',
    clause: 'AIS-156 Am.5 §6.1',
    title: 'Authenticated Pairing & Bonding',
    status: pairingPass ? 'PASS' : 'FAIL',
    severity: pairingPass ? 'INFO' : 'CRITICAL',
    detail: pairingPass
      ? `LE Secure Connections + MITM protection active (${ioCap}).`
      : `Weak pairing detected (mitmProtection=${mitmProtection}, leSecure=${leSecureConnections}, ioCap=${ioCap}, defaultPin=${hardcodedPin}). Vulnerable to unauthorized Just-Works/PIN-bruteforce pairing.`,
    remediation: pairingPass
      ? 'Maintain OOB / Numeric Comparison pairing with unique per-pack passkeys.'
      : 'Enable Bluetooth LE Secure Connections with MITM protection and eliminate static/default passkeys (e.g., 000000/123456).'
  });

  // 2. Telemetry Harvesting Assessment (BLE-02)
  const exposedTelemetryChars = [];
  for (const svc of gattServices) {
    for (const ch of svc.characteristics || []) {
      const props = (ch.properties || []).map((p) => p.toLowerCase());
      const isTelemetry = ch.category === 'telemetry' || /voltage|temp|soc|current|bms/i.test(ch.name || '');
      if (isTelemetry && (props.includes('read') || props.includes('notify')) && !ch.encrypted) {
        exposedTelemetryChars.push(`${svc.uuid || svc.name}:${ch.name || ch.uuid}`);
      }
    }
  }
  const telemetryPass = exposedTelemetryChars.length === 0;
  if (!telemetryPass) riskScore += 20;
  findings.push({
    id: 'BLE-02',
    clause: 'AIS-156 Am.5 §6.2',
    title: 'Encrypted Telemetry Characteristics',
    status: telemetryPass ? 'PASS' : 'FAIL',
    severity: telemetryPass ? 'INFO' : 'HIGH',
    detail: telemetryPass
      ? 'All BMS telemetry characteristics enforce link-layer encryption + authenticated session.'
      : `Cleartext telemetry exposure on: ${exposedTelemetryChars.join(', ')}. Generic BLE scanner apps can harvest cell voltages, temperatures, and SoC.`,
    remediation: telemetryPass
      ? 'Continue enforcing GATT read/notify encryption.'
      : 'Mark all telemetry characteristics ENC_READ/ENC_NOTIFY and require authenticated bonding before notifications.'
  });

  // 3. Unauthorized Contactor / Control Command Injection (BLE-03)
  const vulnerableControlChars = [];
  for (const svc of gattServices) {
    for (const ch of svc.characteristics || []) {
      const props = (ch.properties || []).map((p) => p.toLowerCase());
      const isControl =
        ch.category === 'control' || /contactor|cutoff|shutdown|relay|mosfet|config|write/i.test(ch.name || '');
      const hasWrite = props.includes('write') || props.includes('write_without_response');
      if (isControl && hasWrite && (!ch.encrypted || !ch.authenticated || !ch.signedCommand)) {
        vulnerableControlChars.push(`${ch.name || ch.uuid} (enc=${!!ch.encrypted}, auth=${!!ch.authenticated}, sig=${!!ch.signedCommand})`);
      }
    }
  }
  // Check trace for successful unauthorized command execution
  const unauthorizedExecInTrace = packetTrace.filter(
    (pkt) => pkt.type === 'COMMAND' && !pkt.authenticated && pkt.accepted === true
  );
  const controlPass = vulnerableControlChars.length === 0 && unauthorizedExecInTrace.length === 0;
  if (!controlPass) riskScore += 30;
  findings.push({
    id: 'BLE-03',
    clause: 'AIS-156 Am.5 §6.3',
    title: 'Safety-Critical Control & Contactor Protection',
    status: controlPass ? 'PASS' : 'FAIL',
    severity: controlPass ? 'INFO' : 'CRITICAL',
    detail: controlPass
      ? 'Write/control characteristics reject unauthenticated or unsigned commands.'
      : `Critical safety risk! Unprotected control paths: ${vulnerableControlChars.join('; ')}${
          unauthorizedExecInTrace.length
            ? ` | Trace shows ${unauthorizedExecInTrace.length} unauthenticated command(s) accepted (e.g. ${unauthorizedExecInTrace[0].command}).`
            : ''
        }`,
    remediation: controlPass
      ? 'Keep write-access gated behind mutual auth + vehicle-parked interlock.'
      : 'Block contactor/MOSFET shutoff commands over BLE while vehicle speed > 0; require ECDSA/HMAC-authenticated app tokens and encrypted GATT writes.'
  });

  // 4. Replay & Session Freshness Check (BLE-04)
  const replayAccepted = packetTrace.filter((pkt) => pkt.isReplay === true && pkt.accepted === true);
  const antiReplayConfigured = Boolean(profile.antiReplayNonce || profile.sessionRollingCounter);
  const replayPass = antiReplayConfigured && replayAccepted.length === 0;
  if (!replayPass) riskScore += 15;
  findings.push({
    id: 'BLE-04',
    clause: 'AIS-156 Am.5 §6.4',
    title: 'Anti-Replay, Spoofing & Session Freshness',
    status: replayPass ? 'PASS' : 'FAIL',
    severity: replayPass ? 'INFO' : 'HIGH',
    detail: replayPass
      ? 'Rolling session nonces/counters active; all replayed frames in trace were rejected.'
      : `Replay vulnerability detected (antiReplayNonce=${!!profile.antiReplayNonce}, rollingCounter=${!!profile.sessionRollingCounter}, replayedFramesAccepted=${replayAccepted.length}).`,
    remediation: replayPass
      ? 'Maintain monotonic challenge-response nonce validation per BLE session.'
      : 'Implement per-session CSPRNG challenge-response and monotonic frame counters to reject replayed BLE commands.'
  });

  // 5. FOTA / Firmware Flashing Gate (BLE-05)
  const fotaPass = Boolean(fota.signedFirmwareRequired && fota.secureBootEnabled && fota.rollbackProtection);
  if (!fotaPass) riskScore += 10;
  findings.push({
    id: 'BLE-05',
    clause: 'AIS-156 Am.5 §6.5',
    title: 'Signed Firmware & FOTA Verification Gate',
    status: fotaPass ? 'PASS' : 'FAIL',
    severity: fotaPass ? 'INFO' : 'HIGH',
    detail: fotaPass
      ? `Firmware updates verified via ${fota.signatureAlgorithm || 'ECDSA-P256'} with secure boot & anti-rollback.`
      : `Incomplete FOTA protection (signedFirmware=${!!fota.signedFirmwareRequired}, secureBoot=${!!fota.secureBootEnabled}, rollbackProtection=${!!fota.rollbackProtection}).`,
    remediation: fotaPass
      ? 'Rotate signing keys periodically under CSMS policy.'
      : 'Enforce asymmetric signature verification (ECDSA/Ed25519) in BMS bootloader before flashing over BLE.'
  });

  const failedCount = findings.filter((f) => f.status === 'FAIL').length;

  return {
    standard: `${std.id} — Amendment 5`,
    deviceName: profile.deviceName || 'Unnamed-BMS',
    bleAddress: profile.bleAddress || '00:00:00:00:00:00',
    firmwareVersion: profile.firmwareVersion || 'unknown',
    overallStatus: failedCount === 0 ? 'PASS' : 'FAIL',
    riskScore: Math.min(100, riskScore),
    riskRating: riskScore === 0 ? 'LOW (COMPLIANT)' : riskScore >= 50 ? 'CRITICAL' : 'HIGH',
    summary: {
      totalChecks: findings.length,
      passed: findings.length - failedCount,
      failed: failedCount,
      tracePacketsAnalyzed: packetTrace.length
    },
    findings
  };
}
