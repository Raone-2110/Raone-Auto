import { AIS_STANDARDS } from '../standards/ais-standards.mjs';

/**
 * AIS-189 (CSMS) & AIS-190 (SUMS) Over-The-Air Software Update & RXSWIN Impact Analyzer.
 * Evaluates whether a proposed OTA firmware delta impacts Type-Approved (CMVR Rule 126) parameters
 * and whether Extension of Approval (EoA) at ARAI / ICAT is required prior to fleet rollout.
 */
export function evaluateOtaUpdateImpact(manifest) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('OTA SUMS manifest JSON object is required.');
  }

  const std = AIS_STANDARDS.AIS_189_190;
  const changedModules = Array.isArray(manifest.changedModules) ? manifest.changedModules : [];
  const security = manifest.security || {};

  const impactedStandards = new Set();
  const ecuAssessments = [];
  let requiresExtensionOfApproval = false;
  let requiresReHomologationTest = false;

  for (const mod of changedModules) {
    const domain = String(mod.domain || '').toUpperCase();
    const affectsTypeApprovedParams = Boolean(mod.affectsTypeApprovedParameters);
    const rxswinUpdated =
      Boolean(mod.rxswinChanged) ||
      Boolean(mod.rxswinBefore && mod.rxswinAfter && String(mod.rxswinBefore) !== String(mod.rxswinAfter));
    const safetyCritical = std.safetyCriticalDomains.includes(domain);

    const linkedStandards = [];
    if (domain === 'BMS') linkedStandards.push('AIS-156 / AIS-038 Rev.2');
    if (domain === 'AEBS' || domain === 'BRAKING' || domain === 'STEERING') linkedStandards.push('AIS-162 / AIS-188 / BNCAP');
    if (domain === 'AVAS') linkedStandards.push('AIS-173');
    if (domain === 'POWERTRAIN_TORQUE') linkedStandards.push('AIS-040 / AIS-041');
    if (linkedStandards.length === 0) linkedStandards.push('AIS-189 / AIS-190');

    linkedStandards.forEach((s) => impactedStandards.add(s));

    let regulatoryAction = 'NO_HOMOLOGATION_IMPACT';
    if (affectsTypeApprovedParams && safetyCritical) {
      regulatoryAction = 'MANDATORY_EOA_AND_LAB_RETEST';
      requiresExtensionOfApproval = true;
      requiresReHomologationTest = true;
    } else if (affectsTypeApprovedParams || (safetyCritical && !rxswinUpdated)) {
      regulatoryAction = 'RXSWIN_UPDATE_AND_AGENCY_NOTIFICATION';
      requiresExtensionOfApproval = true;
    }

    const rxswinComplianceOk = !affectsTypeApprovedParams || rxswinUpdated;

    ecuAssessments.push({
      ecuName: mod.ecuName,
      domain,
      fromVersion: mod.fromVersion,
      toVersion: mod.toVersion,
      rxswinBefore: mod.rxswinBefore || 'N/A',
      rxswinAfter: mod.rxswinAfter || 'N/A',
      rxswinComplianceOk,
      safetyCritical,
      affectsTypeApprovedParams,
      linkedStandards,
      regulatoryAction,
      changeSummary: mod.changeSummary || ''
    });
  }

  const csmsChecks = [
    {
      id: 'SUMS-01',
      clause: 'AIS-190 §7.1 (RXSWIN)',
      title: 'RXSWIN Integrity for Type-Approved Software Changes',
      status: ecuAssessments.every((e) => e.rxswinComplianceOk) ? 'PASS' : 'FAIL',
      detail: ecuAssessments.every((e) => e.rxswinComplianceOk)
        ? 'All type-approval-affecting ECU updates increment RXSWIN.'
        : 'One or more ECUs modify type-approved parameters without incrementing RXSWIN.'
    },
    {
      id: 'SUMS-02',
      clause: 'AIS-190 §7.2 (Safe State & Rollback)',
      title: 'Vehicle Immobilization / Safe-Park Precondition & Rollback',
      status: security.safeParkPrecondition && security.atomicRollbackSupported ? 'PASS' : 'FAIL',
      detail:
        security.safeParkPrecondition && security.atomicRollbackSupported
          ? 'OTA installation gated on vehicle parked state with atomic dual-bank rollback.'
          : 'Missing park-state interlock or atomic rollback capability.'
    },
    {
      id: 'SUMS-03',
      clause: 'AIS-189 (CSMS Signature)',
      title: 'End-to-End Signed Manifest & TARA Risk Sign-Off',
      status: security.manifestSigned && security.taraCompleted ? 'PASS' : 'FAIL',
      detail:
        security.manifestSigned && security.taraCompleted
          ? 'Cryptographically signed OTA campaign with completed Threat Analysis & Risk Assessment (TARA).'
          : 'Campaign missing cryptographic manifest signature or CSMS TARA sign-off.'
    }
  ];

  const sumsPassed = csmsChecks.every((c) => c.status === 'PASS');
  const rolloutDecision = !sumsPassed
    ? 'BLOCKED_NON_COMPLIANT'
    : requiresReHomologationTest
      ? 'HOLD_FOR_ARAI_ICAT_RETEST'
      : requiresExtensionOfApproval
        ? 'SUBMIT_EXTENSION_OF_APPROVAL'
        : 'CLEARED_FOR_OTA_ROLLOUT';

  return {
    standard: std.id,
    campaignId: manifest.campaignId || 'OTA-CAMPAIGN',
    vehiclePlatform: manifest.vehiclePlatform || 'EV-Platform',
    tacReference: manifest.tacReference || 'ARAI/TAC/UNASSIGNED',
    overallStatus: sumsPassed ? 'PASS' : 'FAIL',
    rolloutDecision,
    requiresExtensionOfApproval,
    requiresReHomologationTest,
    impactedStandards: [...impactedStandards],
    ecuAssessments,
    checks: csmsChecks
  };
}
