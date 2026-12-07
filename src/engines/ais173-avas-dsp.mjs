import { AIS_STANDARDS } from '../standards/ais-standards.mjs';
import { decodeWavBuffer } from '../utils/parsers.mjs';

/**
 * AIS-173 (UN R138 Aligned) AVAS Acoustic Compliance DSP Engine.
 * Performs Hann-windowed FFT, IEC 61672 A-weighting, 1/3-octave band integration (160 Hz - 5000 Hz),
 * and multi-speed pitch-shift verification (>= 0.8% per km/h).
 */

/**
 * IEC 61672-1 A-weighting curve in dB at frequency f (Hz).
 */
export function aWeightingDb(f) {
  if (f <= 0) return -120;
  const f2 = f * f;
  const c1 = 12194 * 12194;
  const c2 = 20.6 * 20.6;
  const c3 = 107.7 * 107.7;
  const c4 = 737.9 * 737.9;
  const num = c1 * f2 * f2;
  const den = (f2 + c2) * Math.sqrt((f2 + c3) * (f2 + c4)) * (f2 + c1);
  const ra = num / den;
  return 20 * Math.log10(Math.max(ra, 1e-12)) + 2.0;
}

/**
 * In-place iterative Cooley-Tukey Radix-2 FFT.
 * re and im must be Float64Array of power-of-2 length.
 */
export function fftRadix2(re, im) {
  const n = re.length;
  if ((n & (n - 1)) !== 0) {
    throw new Error(`FFT size must be power of 2; got ${n}`);
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  // Butterfly stages
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < half; k++) {
        const angle = step * k;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const idx = i + k + half;
        const tr = wr * re[idx] - wi * im[idx];
        const ti = wr * im[idx] + wi * re[idx];
        re[idx] = re[i + k] - tr;
        im[idx] = im[i + k] - ti;
        re[i + k] += tr;
        im[i + k] += ti;
      }
    }
  }
}

/**
 * Analyze a single mono audio segment (Float64Array or WAV Buffer) and compute:
 * - Overall dB(A) SPL (using calibrationOffsetDb, default 94 dB SPL @ full-scale RMS=1 calibration)
 * - 1/3-octave band levels (160 Hz - 5000 Hz)
 * - Dominant tonal frequency (Hz) for pitch-shift tracking
 */
export function analyzeAvasAudioSegment(audioInput, options = {}) {
  let samples;
  let sampleRate = options.sampleRate || 16000;

  if (Buffer.isBuffer(audioInput)) {
    const decoded = decodeWavBuffer(audioInput);
    samples = decoded.samples;
    sampleRate = decoded.sampleRate;
  } else {
    samples = Float64Array.from(audioInput);
  }

  const fftSize = options.fftSize || 4096;
  const calibrationDbSpl = options.calibrationDbSpl ?? 94.0; // Standard 94 dB SPL mic calibrator reference at 0 dBFS RMS=1
  const centers = AIS_STANDARDS.AIS_173.oneThirdOctaveCentersHz;

  const hop = Math.floor(fftSize / 2);
  const numFrames = Math.max(1, Math.floor((samples.length - fftSize) / hop) + 1);

  // Accumulate power spectrum averaged over frames
  const binCount = fftSize / 2 + 1;
  const avgPowerA = new Float64Array(binCount);
  const hann = new Float64Array(fftSize);
  let hannSumSq = 0;
  for (let i = 0; i < fftSize; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
    hann[i] = w;
    hannSumSq += w * w;
  }
  // Correction so full-scale sine RMS = 1/sqrt(2) -> 0 dBFS corresponds accurately
  const windowNorm = hannSumSq * fftSize * 0.5;

  for (let fIdx = 0; fIdx < numFrames; fIdx++) {
    const start = fIdx * hop;
    const re = new Float64Array(fftSize);
    const im = new Float64Array(fftSize);
    for (let i = 0; i < fftSize; i++) {
      const s = start + i < samples.length ? samples[start + i] : 0;
      re[i] = s * hann[i];
    }
    fftRadix2(re, im);

    for (let k = 1; k < binCount; k++) {
      const freq = (k * sampleRate) / fftSize;
      const magSq = re[k] * re[k] + im[k] * im[k];
      const powerLinear = magSq / windowNorm;
      const weightLinear = Math.pow(10, aWeightingDb(freq) / 10);
      avgPowerA[k] += (powerLinear * weightLinear) / numFrames;
    }
  }

  // Integrate 1/3-octave bands: [fc / 2^(1/6), fc * 2^(1/6)]
  const factor = Math.pow(2, 1 / 6);
  const bands = [];
  let totalAPower = 0;

  // Also track dominant tonal peak in 200 Hz - 4000 Hz for pitch-shift check
  let peakFreqHz = 0;
  let peakPower = -1;

  for (let k = 1; k < binCount; k++) {
    const freq = (k * sampleRate) / fftSize;
    if (freq >= 20 && freq <= 12000) {
      totalAPower += avgPowerA[k];
    }
    if (freq >= 200 && freq <= 4000 && avgPowerA[k] > peakPower) {
      peakPower = avgPowerA[k];
      peakFreqHz = freq;
    }
  }

  for (const fc of centers) {
    const fLow = fc / factor;
    const fHigh = fc * factor;
    let bandPower = 0;
    for (let k = 1; k < binCount; k++) {
      const freq = (k * sampleRate) / fftSize;
      if (freq >= fLow && freq < fHigh) {
        bandPower += avgPowerA[k];
      }
    }
    const dbA = calibrationDbSpl + 10 * Math.log10(Math.max(bandPower, 1e-12));
    bands.push({
      centerHz: fc,
      fLowHz: Math.round(fLow),
      fHighHz: Math.round(fHigh),
      levelDbA: round2(dbA)
    });
  }

  const overallDbA = round2(calibrationDbSpl + 10 * Math.log10(Math.max(totalAPower, 1e-12)));

  return {
    sampleRate,
    durationSec: round2(samples.length / sampleRate),
    overallDbA,
    dominantFreqHz: round2(peakFreqHz),
    bands
  };
}

/**
 * Full AIS-173 Compliance Audit across speed points (10 km/h, 20 km/h, reverse, and optional 5/15 km/h).
 * @param {Array<{speedKmh: number|string, audio: Buffer|Float64Array|number[], calibrationDbSpl?: number}>} speedSamples
 */
export function auditAvasCompliance(speedSamples, metadata = {}) {
  if (!Array.isArray(speedSamples) || speedSamples.length === 0) {
    throw new Error('At least one AVAS speed audio sample is required.');
  }

  const std = AIS_STANDARDS.AIS_173;
  const resultsByPoint = [];

  for (const item of speedSamples) {
    const analysis = analyzeAvasAudioSegment(item.audio, {
      sampleRate: item.sampleRate,
      calibrationDbSpl: item.calibrationDbSpl ?? metadata.calibrationDbSpl ?? 94.0
    });

    const isReverse = String(item.speedKmh).toLowerCase() === 'reverse' || item.reverse === true;
    const speedNum = isReverse ? -6 : Number(item.speedKmh);

    let minOverall = null;
    let bandTable = null;
    if (isReverse) {
      minOverall = std.speedBands.reverse.minDbA;
    } else if (speedNum === 10) {
      minOverall = std.speedBands[10].minDbA;
      bandTable = std.bandMinDbA10;
    } else if (speedNum === 20) {
      minOverall = std.speedBands[20].minDbA;
      bandTable = std.bandMinDbA20;
    }

    const overallPass =
      analysis.overallDbA <= std.overallMaxDbA && (minOverall === null || analysis.overallDbA >= minOverall);

    let bandCheck = null;
    if (bandTable) {
      const passingBands = analysis.bands.filter((b) => b.levelDbA >= (bandTable[b.centerHz] ?? 999));
      const hasLowBand = passingBands.some((b) => b.centerHz <= std.lowBandCeilingHz);
      const hasHighBand = passingBands.some((b) => b.centerHz > std.lowBandCeilingHz);
      const passed = passingBands.length >= std.minRequiredBands && hasLowBand && hasHighBand;
      bandCheck = {
        passed,
        passingBandCentersHz: passingBands.map((b) => b.centerHz),
        hasLowBand,
        hasHighBand,
        bandsWithThreshold: analysis.bands.map((b) => ({
          ...b,
          minRequiredDbA: bandTable[b.centerHz],
          pass: b.levelDbA >= bandTable[b.centerHz]
        }))
      };
    }

    resultsByPoint.push({
      label: isReverse ? 'Reverse (~6 km/h)' : `${speedNum} km/h Forward`,
      speedKmh: speedNum,
      isReverse,
      minOverallDbA: minOverall,
      maxOverallDbA: std.overallMaxDbA,
      overallPass,
      bandCheck,
      ...analysis
    });
  }

  // Pitch shift evaluation across forward speeds
  const forwardPoints = resultsByPoint
    .filter((p) => !p.isReverse && p.speedKmh > 0)
    .sort((a, b) => a.speedKmh - b.speedKmh);

  let pitchShiftPctPerKmh = null;
  let pitchShiftPass = false;
  let pitchDetail = 'Need >= 2 forward speeds (e.g. 10 & 20 km/h) to verify 0.8%/km/h pitch shift.';

  if (forwardPoints.length >= 2) {
    const low = forwardPoints[0];
    const high = forwardPoints[forwardPoints.length - 1];
    const dSpeed = high.speedKmh - low.speedKmh;
    if (dSpeed > 0 && low.dominantFreqHz > 0) {
      const pctChange = ((high.dominantFreqHz - low.dominantFreqHz) / low.dominantFreqHz) * 100;
      pitchShiftPctPerKmh = round2(pctChange / dSpeed);
      pitchShiftPass = pitchShiftPctPerKmh >= std.minPitchShiftPctPerKmh;
      pitchDetail = `Dominant tone shifted from ${low.dominantFreqHz} Hz (@ ${low.speedKmh} km/h) to ${high.dominantFreqHz} Hz (@ ${high.speedKmh} km/h) = ${pitchShiftPctPerKmh}% per km/h (min ${std.minPitchShiftPctPerKmh}%).`;
    }
  }

  const checks = [];
  for (const pt of resultsByPoint) {
    checks.push({
      id: `AVAS-SPL-${pt.isReverse ? 'REV' : pt.speedKmh}`,
      clause: 'AIS-173 §6.2',
      title: `Overall SPL @ ${pt.label}`,
      status: pt.overallPass ? 'PASS' : 'FAIL',
      measured: `${pt.overallDbA} dB(A)`,
      threshold: pt.minOverallDbA !== null ? `${pt.minOverallDbA} – ${pt.maxOverallDbA} dB(A)` : `<= ${pt.maxOverallDbA} dB(A)`,
      detail: pt.overallPass
        ? `Measured ${pt.overallDbA} dB(A) within AIS-173 limits.`
        : `Measured ${pt.overallDbA} dB(A) violates AIS-173 SPL bounds.`
    });
    if (pt.bandCheck) {
      checks.push({
        id: `AVAS-OCT-${pt.speedKmh}`,
        clause: 'AIS-173 §6.2.8',
        title: `1/3-Octave Spectrum Distribution @ ${pt.label}`,
        status: pt.bandCheck.passed ? 'PASS' : 'FAIL',
        measured: `${pt.bandCheck.passingBandCentersHz.length} passing bands (${pt.bandCheck.passingBandCentersHz.join(', ') || 'none'} Hz)`,
        threshold: '>= 2 bands (1 <= 1600 Hz & 1 > 1600 Hz)',
        detail: pt.bandCheck.passed
          ? 'Acoustic energy spans both low (<=1600 Hz) and high (>1600 Hz) 1/3-octave bands.'
          : 'Failed 1/3-octave multi-band coverage requirement.'
      });
    }
  }

  checks.push({
    id: 'AVAS-PITCH',
    clause: 'AIS-173 §6.2.3',
    title: 'Speed-Proportional Frequency (Pitch) Shift',
    status: pitchShiftPass ? 'PASS' : 'FAIL',
    measured: pitchShiftPctPerKmh !== null ? `${pitchShiftPctPerKmh}% / km/h` : 'Insufficient points',
    threshold: `>= ${std.minPitchShiftPctPerKmh}% / km/h`,
    detail: pitchDetail
  });

  const overallStatus = checks.every((c) => c.status === 'PASS') ? 'PASS' : 'FAIL';

  return {
    standard: std.id,
    vehicleModel: metadata.vehicleModel || 'EV-Prototype',
    overallStatus,
    pitchShiftPctPerKmh,
    points: resultsByPoint,
    checks
  };
}

function round2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
