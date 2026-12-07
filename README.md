# PramaanAuto — India Automotive Pre-Homologation & Testing Workbench

**PramaanAuto** is a zero-dependency **Node.js + SQLite + HTML5 Canvas** engineering workbench, REST API, and CLI automation suite built specifically for India's automotive OEMs, EV startups, Tier-1 suppliers, and homologation testing agencies (**ARAI**, **ICAT**, **GARC**).

> 📄 **Project Synopsis PDF:** [`docs/PramaanAuto-Project-Synopsis.pdf`](docs/PramaanAuto-Project-Synopsis.pdf)

---

## Where It Can Be Used (Real-World Indian Industry Applications)

| Sector / User | Regulatory Standard | How PramaanAuto Helps |
|---|---|---|
| **2W / 3W EV OEMs & Battery Pack Assemblers** | **AIS-156 (Rev. 3) / AIS-038 (Rev. 2)** | Pre-validate battery thermal propagation logs before lab abuse testing — verifies the mandatory **≥ 300 s (5-minute)** early audio-visual warning lead time (Annex 8J), contactor isolation, cell voltage imbalance ($\Delta V$), permanent logging completeness, and RFID pack traceability. |
| **EV BMS Firmware & IoT Security Teams** | **AIS-156 Amendment No. 5** | Catch Bluetooth Classic / BLE BMS vulnerabilities before certification — detects Just-Works / default-PIN pairing, cleartext telemetry harvesting (SoC/voltage/temp), unauthenticated discharge-contactor cutoff writes, replay attacks, and unsigned FOTA gates. |
| **Commercial Vehicle (Bus / Truck) OEMs & ADAS Tier-1s** | **AIS-162, AIS-186, AIS-188 & Bharat NCAP 2.0** | Validate M2/M3/N2/N3 AEBS, BSIS, and LDWS drive logs against Indian road edge cases (swerving auto-rickshaws, 2-wheelers, pedestrians) — checks `TTC <= 3.0 s` AEB intervention rules, FCW lead time, and false-positive braking immunity with a 2D top-down replay canvas. |
| **EV NVH & Acoustic Engineering Teams** | **AIS-173 (UN R138 Aligned)** | Run factory-yard AVAS pre-compliance checks on `.wav` pass-by recordings using real FFT + IEC 61672 A-weighting + 1/3-octave bands (`160 Hz – 5,000 Hz`) and verify the **≥ 0.8% / km/h** pitch-shift mandate before booking anechoic chambers. |
| **Connected Vehicle / SDV & OTA Release Teams** | **AIS-189 (CSMS) & AIS-190 (SUMS)** | Assess whether an OTA ECU firmware update changes Type-Approved parameters, verifies RXSWIN increments and safe-park/rollback gates, and flags whether an ARAI/ICAT Extension of Approval (EoA) or lab retest is required. |
| **NABL Testing Labs, HIL Benches & R&D / Academic Labs** | **CMVR Rule 126 Workflows** | Automate pass/fail checks (`exit 0` / `1`) in CI/HIL pipelines via CLI, store every run in embedded SQLite (`node:sqlite`), and export printable HTML/PDF pre-homologation dossiers. |

---

## Hardware & Software Requirements

### 1. Compute Hardware (To Run PramaanAuto Software)
PramaanAuto is lightweight and has zero heavy runtime dependencies:
- **Minimum (Laptop / Dev / Pre-Check):**
  - **CPU:** Dual-core x64 or ARM64 processor (Intel Core i3 / AMD Ryzen 3 or equivalent)
  - **RAM:** `2 GB` free memory (`4 GB` system RAM)
  - **Storage:** `150 MB` free disk space (for repository, sample WAV/CSV files, and SQLite audit DB)
  - **OS:** Windows 10/11, Ubuntu 22.04+, or macOS 13+
  - **Software:** **Node.js ≥ 24.0.0** (tested on v26.14.0, includes built-in `node:sqlite` and `node:test`), **Git**, and Chrome / Edge (for Canvas 2D UI & PDF dossier printing)
- **Recommended (Lab Workstation / HIL Bench):**
  - **CPU:** Quad-core x64 (Intel Core i5/i7 or AMD Ryzen 5/7)
  - **RAM:** `8 GB+` (for multi-megabyte high-sample-rate WAV recordings and long ADAS drive logs)
  - **Storage:** `10 GB+` SSD (for archiving customer test logs, WAVs, and SQLite compliance databases)

### 2. Automotive & Test-Lab Hardware (To Capture Real Vehicle / Rig Data)
PramaanAuto works out-of-the-box with its built-in sample datasets on any laptop. When connecting **real vehicles or lab rigs**, use the hardware below per compliance module:

| Module | Required Field / Lab Hardware | Output Fed Into PramaanAuto |
|---|---|---|
| **AIS-156 Thermal & BMS** | CAN-to-USB adapter (e.g., Peak PCAN-USB / Kvaser / Vector) + BMS UART/CAN logger + K-type thermocouples / DAQ + UHF/HF RFID reader (for pack tag ID) | Exported CSV (`timeSec`, `packVoltageV`, `maxCellTempC`, `maxCellV`, `warningActive`, `contactorClosed`, etc.) |
| **AIS-156 Am.5 BLE Security** | BLE USB dongle / sniffer (e.g., Nordic nRF52840 Dongle, Ubertooth One, or Linux BlueZ adapter) to inspect GATT services & capture pairing/command traces | BLE GATT & trace `.json` profile |
| **India ADAS (AIS-162/186/188)** | Vehicle CAN logger + RTK-GPS/IMU + forward radar/camera perception ECU logging `egoSpeedKmh`, `targetLongitudinalDistM`, `targetLateralOffsetM`, `fcwActive`, `aebActive` | Drive-log `.csv` |
| **AIS-173 AVAS Acoustics** | **IEC 61672 Class 1** calibrated measurement microphone (2 m from vehicle centerline) + **94 dB / 114 dB** acoustic calibrator + USB audio interface (`16 kHz` or `44.1/48 kHz` PCM) + OBD-II/GPS speed sync | Uncompressed PCM `.wav` files at `10 km/h`, `20 km/h`, and `reverse` |
| **AIS-189/190 OTA SUMS** | Vehicle diagnostic/OTA backend or ECU build server generating software manifest & RXSWIN metadata | OTA campaign `.json` manifest |

---

## Step-by-Step Setup Guide

### Step 1: Install Prerequisites
1. **Install Git:**
   - Windows: `winget install Git.Git` (or download from https://git-scm.com)
   - Ubuntu/Debian: `sudo apt update && sudo apt install -y git`
2. **Install Node.js (v24 or v26 LTS/Current):**
   - Windows: `winget install OpenJS.NodeJS` (or download from https://nodejs.org)
   - Ubuntu/Debian (via NodeSource or `nvm`): install Node.js `>= 24`
3. Verify versions in terminal:
   ```powershell
   git --version
   node --version   # Must be v24.0.0 or higher
   ```

### Step 2: Clone the Repository
```powershell
git clone https://github.com/Raone-2110/Raone-Auto.git
cd Raone-Auto
```
*(Notice there is **no `npm install` step** needed — PramaanAuto uses zero third-party npm packages.)*

### Step 3: Generate Sample Test Datasets
Generate the built-in Indian automotive test CSVs, BLE/OTA JSONs, and real 16-bit PCM `.wav` AVAS recordings inside `samples/`:
```powershell
npm run generate-samples
```

### Step 4: Verify Installation with the Automated Test Suite
Run all unit and end-to-end HTTP + SQLite integration tests:
```powershell
npm test
```
Expected result: **`6/6` tests passing** (`AIS-156 Thermal`, `AIS-156 Am.5 BLE`, `India-Edge ADAS`, `AIS-173 AVAS DSP`, `AIS-189/190 OTA SUMS`, and `HTTP Server & SQLite Store`).

### Step 5: Launch the Web Workbench
```powershell
npm start
```
Open **http://127.0.0.1:4173** in Chrome or Edge.
- Optional custom port/host:
  ```powershell
  $env:PORT=8080; $env:HOST='0.0.0.0'; npm start   # Windows PowerShell
  PORT=8080 HOST=0.0.0.0 npm start                # Linux / macOS
  ```
- Click **Run Sample Suite** in the top bar to execute all 5 compliance engines and populate the SQLite database (`data/pramaan.db`).

### Step 6: Run Headless CLI / Export PDF Dossier (Optional)
Run individual checks from terminal or HIL bench scripts and export a printable dossier:
```powershell
node src/cli.mjs thermal --file samples/ais156-thermal-pass.csv --save
node src/cli.mjs dossier --out data/pre-homologation-dossier.html
```
Open the generated HTML dossier (or `http://127.0.0.1:4173/api/dossier`) in Chrome/Edge and press **`Ctrl + P` → Save as PDF**.

---

## How to Use It

### Method 1: Interactive Web Workbench (`http://127.0.0.1:4173`)

1. **Overview & Dossier Tab**
   - Click **Run Sample Suite** (top-right) to execute all 5 Indian compliance modules at once and populate the SQLite **Saved Pre-Homologation Test Runs** table.
   - Click **Open Printable Dossier** in the sidebar (or visit `/api/dossier`) and press `Ctrl+P` → *Save as PDF* to generate a formal audit summary.
2. **AIS-156 Thermal & BMS Tab**
   - Upload your BMS thermal test `.csv` (or click **Load Pass Sample** / **Load Fail Sample**), enter the **Pack ID** and **RFID Tag ID**, and click **Analyze Thermal Propagation**.
   - Inspect the temperature timeline chart (with Warning & Severe Event markers) and clause-by-clause checks (`TH-01` to `TH-05`).
3. **AIS-156 Am.5 BLE Security Tab**
   - Upload your BMS GATT + packet trace `.json` (or toggle **Load Vulnerable BMS** vs. **Load Hardened BMS**) and click **Run Amendment 5 Security Audit**.
   - Review the `0–100` Risk Score, severity rating, and firmware remediation guidance (`BLE-01` to `BLE-05`).
4. **India ADAS (AIS-162/186/188) Tab**
   - Upload a drive-log `.csv` (or click **Load Auto-Rickshaw Cut-In**), select the VRU target type (`auto_rickshaw`, `two_wheeler`, `pedestrian`, `truck`), and click **Validate ADAS Kinematics**.
   - Use **Play / Pause** and the timeline scrubber to watch the animated **2D Top-Down Indian Traffic Replay** alongside live speed, gap, `TTC`, `FCW`, and `AEB` telemetry.
5. **AIS-173 AVAS Acoustics Tab**
   - Upload calibrated 2-meter `.wav` recordings for **10 km/h**, **20 km/h**, and optional **Reverse (~6 km/h)** — or click **Run Real WAV Sample (PASS / FAIL)** to test the built-in synthesized `.wav` files.
   - View the **1/3-Octave Spectrum (160 Hz – 5 kHz)** bar chart with red threshold lines, overall dB(A), and pitch-shift `% / km/h`.
6. **AIS-189/190 OTA & SUMS Tab**
   - Paste or load an OTA campaign manifest JSON and click **Evaluate Homologation Impact** to see the rollout decision (`CLEARED_FOR_OTA_ROLLOUT`, `SUBMIT_EXTENSION_OF_APPROVAL`, `HOLD_FOR_ARAI_ICAT_RETEST`, or `BLOCKED_NON_COMPLIANT`).

---

### Method 2: CLI Automation (for HIL Test Benches & CI/CD)

Every module runs headlessly from the command line and exits with code **`0` (PASS)** or **`1` (FAIL)**, making it easy to wire into hardware test rigs or GitHub Actions. Add `--save` to persist to SQLite or `--json` for machine-readable output.

```powershell
# AIS-156 Thermal Propagation check
node src/cli.mjs thermal --file samples/ais156-thermal-pass.csv --pack-id EV-PACK-01 --rfid IND-RFID-2026-01 --save

# AIS-156 Am.5 BLE Cybersecurity audit
node src/cli.mjs ble --file samples/ais156-ble-vulnerable.json --save

# India-Edge ADAS validation
node src/cli.mjs adas --file samples/adas-auto-cutin-pass.csv --name Pune-Auto-CutIn --save

# AIS-173 AVAS WAV analysis (10 km/h, 20 km/h, Reverse)
node src/cli.mjs avas --wav10 samples/avas-10kmh-pass.wav --wav20 samples/avas-20kmh-pass.wav --wavrev samples/avas-reverse-pass.wav --save

# AIS-189/190 OTA SUMS impact check
node src/cli.mjs ota --file samples/ais190-ota-manifest.json --save

# Export printable HTML dossier from saved SQLite runs
node src/cli.mjs dossier --out data/pre-homologation-dossier.html
```

---

### Method 3: REST API Integration

Start the server (`npm start`) and call the JSON endpoints from Python, MATLAB, LabVIEW, or PowerShell:

| Method & Endpoint | Purpose |
|---|---|
| `GET /api/health` | Health check |
| `GET /api/standards` | Returns active Indian AIS thresholds JSON |
| `POST /api/analyze/thermal` | Body: `{ csvText, packId, rfidTagId }` |
| `POST /api/analyze/ble` | Body: `{ profile }` (GATT + trace JSON) |
| `POST /api/analyze/adas` | Body: `{ csvText, scenarioName, targetType }` |
| `POST /api/analyze/avas` | Body: `{ sampleMode: "pass"\|"fail" }` or `{ files: [{ speedKmh, wavBase64 }] }` |
| `POST /api/analyze/ota` | Body: `{ manifest }` (OTA SUMS JSON) |
| `GET /api/runs` | Lists saved SQLite test runs |
| `GET /api/dossier` | Renders printable HTML pre-homologation dossier |

Example (PowerShell):
```powershell
$csv = Get-Content samples/ais156-thermal-pass.csv -Raw
Invoke-RestMethod -Uri http://127.0.0.1:4173/api/analyze/thermal -Method Post -ContentType 'application/json' -Body (@{
  csvText = $csv
  packId = 'L2-PACK-48V'
  rfidTagId = 'IND-RFID-2026-009'
} | ConvertTo-Json)
```

---

## Input File Formats (For Your Own Lab Data)

1. **AIS-156 Thermal CSV Columns:**
   `timeSec,packVoltageV,packCurrentA,maxCellTempC,minCellTempC,maxCellV,minCellV,socPct,warningActive,contactorClosed,smokeOrFireEvent`
2. **India ADAS CSV Columns:**
   `timeSec,scenarioType,targetType,egoSpeedKmh,egoAccelMps2,targetLongitudinalDistM,targetLateralOffsetM,targetSpeedKmh,inEgoPath,laneOffsetM,fcwActive,aebActive,bsisWarning,ldwWarning`
3. **AIS-173 AVAS Audio:**
   Uncompressed PCM `.wav` (8-bit, 16-bit, 24-bit, or 32-bit int/float) recorded at 2 m pass-by distance (`16 kHz` or `44.1/48 kHz`).
4. **BLE Security & OTA Manifests:**
   Structured JSON following [`samples/ais156-ble-hardened.json`](samples/ais156-ble-hardened.json) and [`samples/ais190-ota-manifest.json`](samples/ais190-ota-manifest.json).

---

## Repository Structure

```text
├── docs/
│   ├── PramaanAuto-Project-Synopsis.pdf   # 4-page formal project synopsis PDF
│   └── PramaanAuto-Synopsis.html          # Editable HTML source for the synopsis
├── public/                                # Web workbench UI (HTML5, CSS3, Canvas 2D)
├── samples/                               # Ready-to-run Indian CSV, JSON & PCM .wav test files
├── src/
│   ├── cli.mjs                            # Headless CLI runner for HIL benches & CI
│   ├── server.mjs                         # HTTP server + REST API
│   ├── db/store.mjs                       # Embedded SQLite persistence (node:sqlite) & dossier builder
│   ├── engines/                           # AIS-156 Thermal, BLE, ADAS, AVAS DSP & OTA SUMS engines
│   ├── standards/ais-standards.mjs        # Centralized Indian AIS regulatory thresholds
│   └── utils/parsers.mjs                  # CSV & multi-bit PCM WAV parsers/encoders
└── tests/
    └── pramaan.test.mjs                   # Automated unit & live HTTP integration tests
```
