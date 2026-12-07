# PramaanAuto — India Automotive Pre-Homologation & Testing Workbench

**PramaanAuto** is a zero-dependency Node.js + SQLite + HTML5 Canvas engineering workbench and CLI automation suite built specifically for India's automotive OEMs, EV startups, Tier-1 suppliers, and testing agencies (**ARAI**, **ICAT**, **GARC**).

## What It Validates
1. **AIS-156 (Rev. 3) / AIS-038 (Rev. 2) Thermal Propagation & BMS Telemetry**
   - Annex 8J mandatory **>= 5-minute (300 s)** early audio-visual warning lead time before severe thermal events
   - Peak `dT/dt` runaway onset, contactor isolation check, cell voltage imbalance (`deltaV`), permanent logging completeness, and RFID traceability
2. **AIS-156 Amendment No. 5 — EV BMS Wireless / BLE Cybersecurity Auditor**
   - Audits Bluetooth LE pairing/bonding (`MITM`, `LE Secure Connections`, default PINs)
   - Detects cleartext telemetry harvesting, unauthenticated contactor shutoff commands, replay attacks, and unsigned FOTA gates
3. **India-Edge ADAS & Bharat NCAP 2.0 Kinematic Validator (`AIS-162`, `AIS-186`, `AIS-188`)**
   - Verifies `AIS-162` AEBS intervention timing (must not start before `TTC <= 3.0 s`), FCW lead time, and braking deceleration
   - Tests false-positive braking immunity against Indian traffic edge cases (auto-rickshaw / 2W cut-ins) + `AIS-186` BSIS & `AIS-188` LDWS coverage
   - Interactive 2D top-down traffic replay canvas
4. **AIS-173 AVAS Acoustic Compliance DSP Engine (UN R138 Aligned)**
   - Real Cooley-Tukey Radix-2 FFT + IEC 61672 A-weighting + 1/3-octave filterbank (`160 Hz – 5,000 Hz`) on 16/24/32-bit PCM `.wav` recordings
   - Validates overall dB(A) bounds (`>= 50` at 10 km/h, `>= 56` at 20 km/h, `>= 47` reverse, `<= 75` max), multi-band distribution (`<= 1600 Hz` & `> 1600 Hz`), and `>= 0.8% / km/h` speed-proportional pitch shift
5. **AIS-189 (CSMS) & AIS-190 (SUMS / OTA) Homologation Impact & Dossier**
   - Evaluates RXSWIN increments, safe-park/atomic-rollback gates, signed manifests, and ARAI/ICAT Extension-of-Approval (EoA) impact
   - Persists all runs in local SQLite (`node:sqlite`) and exports printable HTML/PDF pre-homologation dossiers

## Quick Start
```powershell
cd c:\Users\panka\codes\pramaan-auto

# 1. Generate realistic Indian automotive sample files (CSV, JSON, and real .wav audio)
npm run generate-samples

# 2. Run the full automated test suite
npm test

# 3. Start the Web Workbench (http://127.0.0.1:4173)
npm start
```

## CLI Usage (for HIL Test Benches & CI)
```powershell
node src/cli.mjs thermal --file samples/ais156-thermal-pass.csv --save
node src/cli.mjs ble --file samples/ais156-ble-vulnerable.json --save
node src/cli.mjs adas --file samples/adas-auto-cutin-pass.csv --save
node src/cli.mjs avas --wav10 samples/avas-10kmh-pass.wav --wav20 samples/avas-20kmh-pass.wav --wavrev samples/avas-reverse-pass.wav --save
node src/cli.mjs ota --file samples/ais190-ota-manifest.json --save
node src/cli.mjs dossier --out pre-homologation-dossier.html
```
