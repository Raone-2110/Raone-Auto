#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { analyzeThermalTelemetry } from './engines/ais156-thermal.mjs';
import { auditBmsBleSecurity } from './engines/ais156-ble-security.mjs';
import { validateAdasScenario } from './engines/adas-india-validator.mjs';
import { auditAvasCompliance } from './engines/ais173-avas-dsp.mjs';
import { evaluateOtaUpdateImpact } from './engines/ais190-ota-sums.mjs';
import { PramaanStore } from './db/store.mjs';
import { generateAllSamples } from './samples/generate-samples.mjs';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function printUsage() {
  console.log(`
PramaanAuto CLI — India Automotive & Testing Compliance Engine

Usage:
  node src/cli.mjs init-samples
  node src/cli.mjs thermal --file <path.csv> [--pack-id ID] [--rfid TAG] [--save] [--json]
  node src/cli.mjs ble --file <profile.json> [--save] [--json]
  node src/cli.mjs adas --file <scenario.csv> [--name NAME] [--save] [--json]
  node src/cli.mjs avas --wav10 <10kmh.wav> --wav20 <20kmh.wav> [--wavrev <rev.wav>] [--model NAME] [--save] [--json]
  node src/cli.mjs ota --file <manifest.json> [--save] [--json]
  node src/cli.mjs dossier --out <dossier.html>
`);
}

function printHumanResult(title, res) {
  console.log(`\n=== ${title} ===`);
  console.log(`Standard : ${res.standard}`);
  console.log(`Result   : ${res.overallStatus}`);
  const items = res.checks || res.findings || [];
  for (const c of items) {
    console.log(`  [${c.status}] ${c.id} (${c.clause}) — ${c.title}`);
    if (c.measured) console.log(`      Measured : ${c.measured} (Required: ${c.threshold})`);
    console.log(`      Detail   : ${c.detail}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];

  if (!cmd || args.help) {
    printUsage();
    process.exit(0);
  }

  if (cmd === 'init-samples') {
    const dir = generateAllSamples();
    console.log(`Samples generated in ${dir}`);
    process.exit(0);
  }

  let result;
  let moduleName = cmd;
  let targetName = 'Specimen';

  if (cmd === 'thermal') {
    if (!args.file) throw new Error('--file <csv> is required');
    const csvText = fs.readFileSync(path.resolve(args.file), 'utf8');
    targetName = args['pack-id'] || path.basename(args.file);
    result = analyzeThermalTelemetry(csvText, {
      packId: targetName,
      rfidTagId: args.rfid || 'IND-REESS-RFID-2026-001'
    });
  } else if (cmd === 'ble') {
    if (!args.file) throw new Error('--file <json> is required');
    const profile = JSON.parse(fs.readFileSync(path.resolve(args.file), 'utf8'));
    targetName = profile.deviceName || path.basename(args.file);
    result = auditBmsBleSecurity(profile);
  } else if (cmd === 'adas') {
    if (!args.file) throw new Error('--file <csv> is required');
    const csvText = fs.readFileSync(path.resolve(args.file), 'utf8');
    targetName = args.name || path.basename(args.file);
    result = validateAdasScenario(csvText, { scenarioName: targetName });
  } else if (cmd === 'avas') {
    if (!args.wav10 || !args.wav20) throw new Error('--wav10 and --wav20 are required');
    const samples = [
      { speedKmh: 10, audio: fs.readFileSync(path.resolve(args.wav10)) },
      { speedKmh: 20, audio: fs.readFileSync(path.resolve(args.wav20)) }
    ];
    if (args.wavrev) {
      samples.push({ speedKmh: 'reverse', audio: fs.readFileSync(path.resolve(args.wavrev)) });
    }
    targetName = args.model || 'EV-AVAS-Unit';
    result = auditAvasCompliance(samples, { vehicleModel: targetName });
  } else if (cmd === 'ota') {
    if (!args.file) throw new Error('--file <json> is required');
    const manifest = JSON.parse(fs.readFileSync(path.resolve(args.file), 'utf8'));
    targetName = manifest.campaignId || path.basename(args.file);
    result = evaluateOtaUpdateImpact(manifest);
  } else if (cmd === 'dossier') {
    const store = new PramaanStore();
    const html = store.buildDossierHtml(args.platform || 'Indian EV / CV Platform');
    store.close();
    const outPath = path.resolve(args.out || 'pramaan-dossier.html');
    fs.writeFileSync(outPath, html, 'utf8');
    console.log(`Pre-homologation dossier written to ${outPath}`);
    process.exit(0);
  } else {
    printUsage();
    process.exit(1);
  }

  if (args.save) {
    const store = new PramaanStore();
    store.saveRun({
      module: moduleName,
      standard: result.standard,
      targetName,
      overallStatus: result.overallStatus,
      summary: result.metrics || result.summary || { rolloutDecision: result.rolloutDecision },
      result
    });
    store.close();
  }

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printHumanResult(`PramaanAuto: ${moduleName.toUpperCase()}`, result);
  }

  process.exit(result.overallStatus === 'PASS' ? 0 : 1);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(2);
});
