import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AIS_STANDARDS } from './standards/ais-standards.mjs';
import { analyzeThermalTelemetry } from './engines/ais156-thermal.mjs';
import { auditBmsBleSecurity } from './engines/ais156-ble-security.mjs';
import { validateAdasScenario } from './engines/adas-india-validator.mjs';
import { auditAvasCompliance } from './engines/ais173-avas-dsp.mjs';
import { evaluateOtaUpdateImpact } from './engines/ais190-ota-sums.mjs';
import { PramaanStore } from './db/store.mjs';
import { generateAllSamples } from './samples/generate-samples.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const SAMPLES_DIR = path.resolve(__dirname, '../samples');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.csv': 'text/csv; charset=utf-8'
};

export function createPramaanServer({ dbPath, samplesDir = SAMPLES_DIR } = {}) {
  if (!fs.existsSync(path.join(samplesDir, 'ais156-thermal-pass.csv'))) {
    generateAllSamples(samplesDir);
  }
  const store = new PramaanStore(dbPath);

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;

      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { status: 'ok', service: 'PramaanAuto', timestamp: new Date().toISOString() });
      }

      if (req.method === 'GET' && pathname === '/api/standards') {
        return sendJson(res, 200, AIS_STANDARDS);
      }

      if (req.method === 'GET' && pathname === '/api/samples') {
        const files = fs.existsSync(samplesDir) ? fs.readdirSync(samplesDir).sort() : [];
        return sendJson(res, 200, { files });
      }

      if (req.method === 'GET' && pathname.startsWith('/api/samples/')) {
        const name = path.basename(pathname.slice('/api/samples/'.length));
        const filePath = path.join(samplesDir, name);
        if (!filePath.startsWith(samplesDir) || !fs.existsSync(filePath)) {
          return sendJson(res, 404, { error: 'Sample not found' });
        }
        const ext = path.extname(name);
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        return fs.createReadStream(filePath).pipe(res);
      }

      if (req.method === 'GET' && pathname === '/api/runs') {
        const limit = Number(url.searchParams.get('limit') || 50);
        return sendJson(res, 200, { runs: store.listRuns(limit) });
      }

      if (req.method === 'GET' && pathname.startsWith('/api/runs/')) {
        const runUid = pathname.slice('/api/runs/'.length);
        const run = store.getRun(runUid);
        if (!run) return sendJson(res, 404, { error: 'Run not found' });
        return sendJson(res, 200, run);
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/runs/')) {
        const runUid = pathname.slice('/api/runs/'.length);
        store.deleteRun(runUid);
        return sendJson(res, 200, { deleted: runUid });
      }

      if (req.method === 'GET' && pathname === '/api/dossier') {
        const platform = url.searchParams.get('platform') || 'Indian EV / CV Platform';
        const html = store.buildDossierHtml(platform);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }

      if (req.method === 'POST' && pathname === '/api/analyze/thermal') {
        const body = await readJsonBody(req);
        const result = analyzeThermalTelemetry(body.csvText || body.rows, {
          packId: body.packId || 'EV-REESS-PACK',
          rfidTagId: body.rfidTagId
        });
        const saved = body.save !== false ? store.saveRun({
          module: 'AIS-156 Thermal',
          standard: result.standard,
          targetName: result.packId,
          overallStatus: result.overallStatus,
          summary: result.metrics,
          result
        }) : null;
        return sendJson(res, 200, { ...result, saved });
      }

      if (req.method === 'POST' && pathname === '/api/analyze/ble') {
        const body = await readJsonBody(req);
        const profile = typeof body.profile === 'string' ? JSON.parse(body.profile) : body.profile || body;
        const result = auditBmsBleSecurity(profile);
        const saved = body.save !== false ? store.saveRun({
          module: 'AIS-156 Am.5 BLE',
          standard: result.standard,
          targetName: result.deviceName,
          overallStatus: result.overallStatus,
          summary: result.summary,
          result
        }) : null;
        return sendJson(res, 200, { ...result, saved });
      }

      if (req.method === 'POST' && pathname === '/api/analyze/adas') {
        const body = await readJsonBody(req);
        const result = validateAdasScenario(body.csvText || body.rows, {
          scenarioName: body.scenarioName || 'Indian-Traffic-Scenario',
          targetType: body.targetType
        });
        const saved = body.save !== false ? store.saveRun({
          module: 'India ADAS',
          standard: result.standard,
          targetName: result.scenarioName,
          overallStatus: result.overallStatus,
          summary: result.metrics,
          result
        }) : null;
        return sendJson(res, 200, { ...result, saved });
      }

      if (req.method === 'POST' && pathname === '/api/analyze/avas') {
        const body = await readJsonBody(req, 15 * 1024 * 1024);
        let speedSamples = [];

        if (body.sampleMode === 'pass' || body.sampleMode === 'fail') {
          const wav10 = fs.readFileSync(path.join(samplesDir, 'avas-10kmh-pass.wav'));
          const wav20 = fs.readFileSync(
            path.join(samplesDir, body.sampleMode === 'pass' ? 'avas-20kmh-pass.wav' : 'avas-20kmh-fail.wav')
          );
          const wavRev = fs.readFileSync(path.join(samplesDir, 'avas-reverse-pass.wav'));
          speedSamples = [
            { speedKmh: 10, audio: wav10 },
            { speedKmh: 20, audio: wav20 },
            { speedKmh: 'reverse', audio: wavRev }
          ];
        } else if (Array.isArray(body.files)) {
          speedSamples = body.files.map((f) => ({
            speedKmh: f.speedKmh,
            calibrationDbSpl: f.calibrationDbSpl,
            audio: Buffer.from(f.wavBase64, 'base64')
          }));
        } else {
          return sendJson(res, 400, { error: 'Provide sampleMode ("pass"|"fail") or files[] with wavBase64.' });
        }

        const result = auditAvasCompliance(speedSamples, {
          vehicleModel: body.vehicleModel || 'EV-AVAS-Prototype',
          calibrationDbSpl: body.calibrationDbSpl
        });
        const saved = body.save !== false ? store.saveRun({
          module: 'AIS-173 AVAS',
          standard: result.standard,
          targetName: result.vehicleModel,
          overallStatus: result.overallStatus,
          summary: { pitchShiftPctPerKmh: result.pitchShiftPctPerKmh },
          result
        }) : null;
        return sendJson(res, 200, { ...result, saved });
      }

      if (req.method === 'POST' && pathname === '/api/analyze/ota') {
        const body = await readJsonBody(req);
        const manifest = typeof body.manifest === 'string' ? JSON.parse(body.manifest) : body.manifest || body;
        const result = evaluateOtaUpdateImpact(manifest);
        const saved = body.save !== false ? store.saveRun({
          module: 'AIS-189/190 OTA',
          standard: result.standard,
          targetName: result.campaignId,
          overallStatus: result.overallStatus,
          summary: { rolloutDecision: result.rolloutDecision },
          result
        }) : null;
        return sendJson(res, 200, { ...result, saved });
      }

      // Static frontend serving
      if (req.method === 'GET') {
        const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const resolved = path.resolve(PUBLIC_DIR, relPath);
        if (!resolved.startsWith(PUBLIC_DIR) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
          return sendJson(res, 404, { error: 'Not found' });
        }
        const ext = path.extname(resolved);
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        return fs.createReadStream(resolved).pipe(res);
      }

      return sendJson(res, 405, { error: 'Method not allowed' });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  });

  server.on('close', () => store.close());
  return { server, store };
}

function sendJson(res, status, payload) {
  const data = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data)
  });
  res.end(data);
}

function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error(`Invalid JSON payload: ${e.message}`));
      }
    });
    req.on('error', reject);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  const host = process.env.HOST || '127.0.0.1';
  const { server } = createPramaanServer();
  server.listen(port, host, () => {
    console.log(`PramaanAuto Engineering Workbench running at http://${host}:${port}`);
  });
}
