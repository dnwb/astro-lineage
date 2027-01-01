import assert from "node:assert/strict";
import { test } from "node:test";
import { join, resolve } from "node:path";
import { writeFile, stat, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createTemporaryWorkspace } from "./helpers/temporary-workspace.mjs";

import {
  canonicalizeTransientId,
  extractEventIdentifierCandidates,
  isSameEventAlias,
  unifyEventAliases,
  resolveCanonicalT0,
  selectBestRedshift,
  shouldArchiveEvent,
  formatCanonicalT0Badge,
  formatRedshiftBadge,
  formatAliasList,
  formatMultiMessengerBadges,
} from "../src/domain/gcn-domain.mjs";

import {
  extractDataFromCircular,
  extractDeterministicPhotometry,
  synthesizeEventLedger,
  discoverRecentGcnEvents,
  trackEvent,
} from "../scripts/gcn-tracker.mjs";

const execFileAsync = promisify(execFile);

const hasPlotEnvironment = await (async () => {
  try {
    await execFileAsync("python3", ["-c", "import numpy, matplotlib"]);
    return true;
  } catch {
    return false;
  }
})();

// =============================================================================
// Slice 1: Alias Unification, Deduplication & Canonical T0 Priority
// =============================================================================
test("Slice 1: canonicalizeTransientId standardizes casing and spacing across transient classes", () => {
  assert.equal(canonicalizeTransientId("GRB261029A"), "GRB 261029A");
  assert.equal(canonicalizeTransientId("GRB 261029A"), "GRB 261029A");
  assert.equal(canonicalizeTransientId("AT 2026AHAW"), "AT 2026ahaw");
  assert.equal(canonicalizeTransientId("AT2026ahaw"), "AT 2026ahaw");
  assert.equal(canonicalizeTransientId("SN 2024ABC"), "SN 2024abc");
  assert.equal(canonicalizeTransientId("SN2024abc"), "SN 2024abc");
  assert.equal(canonicalizeTransientId("EP240414a"), "EP 240414a");
  assert.equal(canonicalizeTransientId("GW170817"), "GW170817");
  assert.equal(canonicalizeTransientId("GOTO26LLT"), "GOTO26LLT");
  assert.equal(canonicalizeTransientId("SWIFT J1913.1+1946"), "Swift J1913.1+1946");
  assert.equal(canonicalizeTransientId("Swift J1913.1+1946"), "Swift J1913.1+1946");
});

test("Slice 1: unifyEventAliases separates candidate extraction from same-event judgment", () => {
  const subject = "GRB 261029A: Optical observations of afterglow";
  const body = `
    We report follow-up observations of GRB261029A detected by Fermi and SVOM.
    The optical counterpart was first identified as AT 2026AHAW (AT2026ahaw)
    and GOTO candidate GOTO26LLT.
    The light curve is brighter than GRB 130427A at a similar epoch.
  `;

  // Stage 1: extraction finds all normalized unique candidate IDs including comparisons
  const candidates = extractEventIdentifierCandidates(subject, body, "GRB 261029A");
  assert.ok(candidates.includes("GRB 261029A"));
  assert.ok(candidates.includes("AT 2026ahaw"));
  assert.ok(candidates.includes("GOTO26LLT"));
  assert.ok(candidates.includes("GRB 130427A"));

  // Stage 2: same-event judgment keeps counterparts and rejects historical comparisons
  assert.equal(isSameEventAlias("GRB 261029A", "AT 2026ahaw", { subject, body }), true);
  assert.equal(isSameEventAlias("GRB 261029A", "GOTO26LLT", { subject, body }), true);
  assert.equal(isSameEventAlias("GRB 261029A", "GRB 130427A", { subject, body }), false);

  const unified = unifyEventAliases(subject, body, "GRB 261029A");

  assert.equal(unified.primary_id, "GRB 261029A");
  assert.deepEqual(unified.aliases, ["AT 2026ahaw", "GOTO26LLT"]);
  assert.deepEqual(unified.all_ids, ["GRB 261029A", "AT 2026ahaw", "GOTO26LLT"]);

  // Title formatting preview check:
  const title = `${unified.primary_id}${unified.aliases.length ? " / " + unified.aliases.join(" / ") : ""}`;
  assert.equal(title, "GRB 261029A / AT 2026ahaw / GOTO26LLT");
});

test("Slice 1: GCN 32748 regression - historical comparison GRB 130427A is NOT an alias of GRB 221009A", () => {
  const subject =
    "GRB 221009A: a 397.7 GeV photon observed by Fermi-LAT at 0.4 day after the GBM trigger";
  const body = `Zi-Qing Xia, Yun Wang, Qiang Yuan and Yi-Zhong Fan (Purple Mountain Observatory) report:

We have analyzed the long-term (MET: 687014224, 687139205) Fermi-LAT gamma-ray observations above 100 MeV of GRB 221009A, a burst characterized by its huge power, a low redshift as well as the highest energy photons (Kennea et al. GCN #32635, Veres et al. GCN #32636, Lesage et al. GCN #32642, Bissaldi et al. GCN #32637, Svinkin et al. GCN #32641, Huang et al. GCN #32677).

We find a 397.7 GeV photon at 0.27 degree from the LAT localization of GRB 221009A (RA = 288.282, Dec = 19.495, from Pillera et al. GCN #32658), arriving at 33554 seconds after the Fermi-GBM trigger. The location of this event is RA = 288.252, Dec = 19.763, which is close to the LHAASO localization of GRB 221009A (RA = 288.3, Dec = 19.7, from Huang et al. GCN #32677).

From a preliminary analysis, the 397.7 GeV event is found to be associated with GRB 221009A at a significance level of >3 sigma, which would be the most energetic GRB photon detected by Fermi-LAT so far (The previous records are a 99.3 GeV photon from GRB 221009A at an early time and a 95 GeV photon from GRB 130427A). Pre-GRB 221009A, just two photon events around 100 GeV had been observed by Fermi-LAT within 0.5 degree of GRB 221009A, suggesting a rather low chance coincidence probability of being a background. Furthermore, the GeV emission of GRB 221009A lasted more than one day.`;

  const candidates = extractEventIdentifierCandidates(subject, body, "GRB 221009A");
  assert.ok(candidates.includes("GRB 130427A"));

  const unified = unifyEventAliases(subject, body, "GRB 221009A");
  assert.equal(unified.primary_id, "GRB 221009A");
  assert.ok(!unified.aliases.includes("GRB 130427A"));
  assert.deepEqual(unified.aliases, []);
});

test("Slice 1: GCN 32800 regression - spectral comparison SN 1998bw is NOT an alias of GRB 221009A", () => {
  const subject = "GRB 221009A: Spectroscopic detection of emerging SN features";
  const body = `A. de Ugarte Postigo (OCA), L. Izzo (DARK/NBI), C. C. Thoene
 (ASU-CAS), J. P. U. Fynbo (DAWN/NBI), D. A. Kann (Goethe Univ.), 
J. F. Agui Fernandez (IAA-CSIC), N. R. Tanvir (Leicester Univ.) report:

We have been spectroscopically monitoring the evolution of the 
extremely bright GRB 221009A (Swift detection: Dichiara et al., 
GCN 32632; Fermi GBM detection: Veres et al., GCN 32636) using 
OSIRIS at the 10.4m GTC telescope. In a spectrum combining data 
taken on 16 and 17 October (at an average time of ~8 days after the 
burst), covering the spectral range between 3700 and 10000 AA, the 
emission is still clearly dominated by the afterglow. However, after 
subtracting a model of the continuum, the spectrum shows undulations 
characteristic of a GRB-SN. In particular we identify broad features at 
similar wavelengths (after correcting for the redshift difference) as 
those present in SN 1998bw, with somewhat larger velocities. This is 
indicative of the emergence of the associated supernova. Further 
follow-up observations are planned.`;

  const candidates = extractEventIdentifierCandidates(subject, body, "GRB 221009A");
  assert.ok(candidates.includes("SN 1998bw"));

  const unified = unifyEventAliases(subject, body, "GRB 221009A");
  assert.equal(unified.primary_id, "GRB 221009A");
  assert.ok(!unified.aliases.includes("SN 1998bw"));
  assert.deepEqual(unified.aliases, []);
});

test("Slice 1: GCN 32637 regression - Swift J1913.1+1946 IS recognized as a true alias of GRB 221009A", () => {
  const subject = "GRB 221009A or Swift J1913.1+1946: Fermi-LAT detection";
  const body = `E Bissaldi (Politecnico and INFN Bari), N. Omodei (Stanford Univ.),
M. Kerr (NRL), report on behalf of the Fermi-LAT team:


At 14:17:05.99 on October, 09, 2022 Fermi-LAT detected high-energy emission
from Swift J1913.1+1946 or GRB 221009A, which was reported by
Swift (Dichiara et al. GCN #32632) and by GBM (Veres et al. GCN #32636).
The best LAT on-ground location is found to be

RA, Dec = 288.21, 19.73 (J2000)

with an error radius of 0.09 deg (90 % containment, statistical error only).
This was 94 deg from the LAT boresight at the time of the trigger.`;

  const candidates = extractEventIdentifierCandidates(subject, body, "GRB 221009A");
  assert.ok(candidates.includes("Swift J1913.1+1946"));

  const unified = unifyEventAliases(subject, body, "GRB 221009A");
  assert.equal(unified.primary_id, "GRB 221009A");
  assert.ok(unified.aliases.includes("Swift J1913.1+1946"));
  assert.deepEqual(unified.aliases, ["Swift J1913.1+1946"]);
});

test("Slice 1: associated supernova SN 2022xiw and same-day cross-facility EP 241030a are accepted while distinct GRBs are rejected", () => {
  const snUnified = unifyEventAliases(
    "GRB 221009A: photometric detection of SN 2022xiw",
    "We report observations of the associated supernova SN 2022xiw of GRB 221009A.",
    "GRB 221009A"
  );
  assert.equal(snUnified.primary_id, "GRB 221009A");
  assert.deepEqual(snUnified.aliases, ["SN 2022xiw"]);

  const epUnified = unifyEventAliases(
    "EP 241030a / GRB 241030A: X-ray and gamma-ray trigger",
    "This burst was also compared with GRB 241026A.",
    "GRB 241030A"
  );
  assert.equal(epUnified.primary_id, "GRB 241030A");
  assert.deepEqual(epUnified.aliases, ["EP 241030a"]);
});

test("Slice 1: resolveCanonicalT0 enforces strict instrument priority hierarchy (GW > Fermi/GBM > Swift/BAT > SVOM/ECLAIRs)", () => {
  // Candidate pool with SVOM, Fermi, Swift, and EP
  const candidates = [
    { instrument: "SVOM/ECLAIRs", utc_iso: "2026-10-29T01:27:00.000Z", circular_id: 46072 },
    { instrument: "Swift/BAT", utc_iso: "2026-10-29T01:27:01.000Z", circular_id: 46074 },
    { instrument: "Fermi/GBM", utc_iso: "2026-10-29T01:27:03.000Z", circular_id: 46071 },
    { instrument: "EP/WXT", utc_iso: "2026-10-29T01:27:05.000Z", circular_id: 46075 },
  ];

  const canonical = resolveCanonicalT0(candidates);
  assert.ok(canonical);
  assert.equal(canonical.instrument, "Fermi/GBM");
  assert.equal(canonical.utc_iso, "2026-10-29T01:27:03.000Z");
  assert.equal(canonical.circular_id, 46071);

  // If a GW candidate arrives, GW takes precedence over Fermi
  const withGw = [
    ...candidates,
    { instrument: "GW/LIGO", utc_iso: "2026-10-29T01:26:59.000Z", circular_id: 46070 },
  ];
  const gwWinner = resolveCanonicalT0(withGw);
  assert.equal(gwWinner.instrument, "GW");
  assert.equal(gwWinner.utc_iso, "2026-10-29T01:26:59.000Z");
});

// =============================================================================
// Slice 2: Zero-Homogenization Photometry Extraction Across Diverse Facilities
// =============================================================================
test("Slice 2: extracts zero-homogenization photometry, missing uncertainties, approximate epochs, and 3-sigma limits", async () => {
  // Mock circulars representing real GCN reports
  const circulars = [
    // GCN 46071: Fermi GBM trigger (canonical T0)
    {
      circularId: 46071,
      subject: "GRB 261029A: Fermi GBM Detection",
      submitter: "Fermi",
      createdOn: new Date("2026-10-29T01:30:00Z").getTime(),
      body: "At 01:27:03.00 UT on 29 October 2026, the Fermi Gamma-ray Burst Monitor (GBM) triggered and located GRB 261029A.",
    },
    // GCN 46073: GOTO early detection (L band)
    {
      circularId: 46073,
      subject: "GRB 261029A: GOTO detection of optical counterpart",
      submitter: "D. O'Neill",
      createdOn: new Date("2026-10-29T02:00:00Z").getTime(),
      body: "We detected the afterglow: L = 13.69 ± 0.01 AB mag at 01:39:12 (+0.20h)",
    },
    // GCN 46082: LCO initial report (will be superseded by 46084)
    {
      circularId: 46082,
      subject: "GRB 261029A: LCO observations",
      submitter: "Yin",
      createdOn: new Date("2026-10-29T04:00:00Z").getTime(),
      body: "r = 17.25 +/- 0.02 AB (mid-time 2.17 hr after the trigger)\nz = 17.34 +/- 0.04 AB (mid-time 2.83 hr after the trigger)",
    },
    // GCN 46084: LCO corrected calibration
    {
      circularId: 46084,
      subject: "GRB 261029A: correction to GCN 46082 (LCO observations)",
      submitter: "Yin",
      createdOn: new Date("2026-10-29T05:00:00Z").getTime(),
      body: "r = 17.25 +/- 0.02 AB (mid-time 2.17 hr after the trigger)\nz = 17.34 +/- 0.04 AB (mid-time 2.83 hr after the trigger)",
    },
    // GCN 46101: Liverpool Telescope (approximate epoch + detection)
    {
      circularId: 46101,
      subject: "GRB 261029A: Liverpool Telescope observations",
      submitter: "Dimple",
      createdOn: new Date("2026-10-29T21:00:00Z").getTime(),
      body: "Observations started on 2026-10-29 at 20:11:47 UT (0.790 days after the burst).\nWe clearly detected the afterglow with magnitude 20.37+/- 0.06 in r-band.",
    },
    // GCN 46102: Ondrejov D50 (unreported uncertainty + approximate epoch)
    {
      circularId: 46102,
      subject: "GRB 261029A: Ondrejov D50 optical observations, possible rebrightening",
      submitter: "Novotny",
      createdOn: new Date("2026-10-29T22:00:00Z").getTime(),
      body: "The photometry suggests the afterglow reached i~19.6 at 0.75 day post-burst.",
    },
    // GCN 46103: LCO Siding Spring table (r', i', g')
    {
      circularId: 46103,
      subject:
        "GRB 261029A: ULL-ASTRO-MASTER observations with LCO 1-m telescope at Siding Spring Observatory",
      submitter: "Rodriguez-Torres",
      createdOn: new Date("2026-10-29T23:00:00Z").getTime(),
      body: `
Date (UT, mid-time)       | filter  |  mag   | error | 
------------------------------------------------------
2026-10-29 10:25:56           r'      19.61     0.05
2026-10-29 10:56:32           i'      19.33     0.07
2026-10-29 11:32:06           g'      20.78     0.10
      `,
    },
    // GCN 46104: WFST table (g band)
    {
      circularId: 46104,
      subject: "GRB 261029A: WFST optical observations",
      submitter: "Yan-Long Hua",
      createdOn: new Date("2026-10-30T00:00:00Z").getTime(),
      body: `
MJD | exposure time (s) | band |  mag (AB) 
-------------|-------------------|------|---------------
    61342.56469907407     |         120        | g |  20.73+/-0.02
      `,
    },
    // GCN 46099: Panzhihua 60cm (L band)
    {
      circularId: 46099,
      subject: "GRB 261029A: Optical detection with 60cm Panzhihua Telescope",
      submitter: "Zhao",
      createdOn: new Date("2026-10-30T01:00:00Z").getTime(),
      body: `
The observations were initiated at 2026-10-29T13:38:33.40 (~12.19 hours after the trigger) with the 60cm Panzhihua Telescope.
MJD (Exp_Start)       MAG                          FILTER
61342.56844            20.23 +/- 0.15              L
      `,
    },
    // GCN 46113: PKU 60cm late-time 3-sigma upper limits
    {
      circularId: 46113,
      subject: "GRB 261029A: PKU 60cm telescope observations",
      submitter: "Kang",
      createdOn: new Date("2026-10-30T12:00:00Z").getTime(),
      body: `
Filter | Start_UT | T_mid - T0 (days) | Filter | Exposure | Mag / Upper Limit
---|---|---|---|---|---
| 2026-10-30 | 11:00 | 1.430 | r | 1800 | > 22.14 |
| 2026-10-30 | 12:00 | 1.500 | i | 1800 | > 21.48 |
      `,
    },
  ];

  const ledger = synthesizeEventLedger("grb-261029a", circulars, {
    targetPrimaryId: "GRB 261029A",
  });
  assert.ok(ledger);
  assert.equal(ledger.primary_id, "GRB 261029A");
  assert.ok(ledger.canonical_t0);
  assert.equal(ledger.canonical_t0.instrument, "Fermi/GBM");
  assert.equal(ledger.canonical_t0.utc_iso, "2026-10-29T01:27:03.000Z");

  const pts = ledger.photometry_points;
  assert.ok(pts.length >= 10, `Expected >= 10 photometry points, got ${pts.length}`);

  // 1. GOTO L-band
  const gotoPt = pts.find((p) => p.telescope === "GOTO");
  assert.ok(gotoPt);
  assert.equal(gotoPt.mag, 13.69);
  assert.equal(gotoPt.mag_err, 0.01);
  assert.equal(gotoPt.band, "Clear/L");
  assert.equal(gotoPt.dt_hours, 0.2);

  // 2. Liverpool Telescope (GCN 46101): r = 20.37 +/- 0.06 at 18.96h
  const ltPt = pts.find((p) => p.telescope === "Liverpool" && p.band === "r");
  assert.ok(ltPt, "Liverpool r-band point must be extracted");
  assert.equal(ltPt.mag, 20.37);
  assert.equal(ltPt.mag_err, 0.06);
  assert.equal(ltPt.dt_hours, 18.96);
  assert.equal(ltPt.time_approximate, true);

  // 3. Ondrejov D50 (GCN 46102): i~19.6 at 18h (missing error, approximate time)
  const d50Pt = pts.find((p) => p.telescope === "Ondrejov D50");
  assert.ok(d50Pt, "D50 point must be extracted");
  assert.equal(d50Pt.mag, 19.6);
  assert.equal(d50Pt.mag_err, null);
  assert.equal(d50Pt.time_approximate, true);
  assert.equal(d50Pt.discrepancy_note, "uncertainty not reported");

  // 4. LCO Siding Spring (GCN 46103): r'=19.61, i'=19.33, g'=20.78
  const lcoR = pts.find((p) => p.circular_id === 46103 && p.band === "r");
  const lcoI = pts.find((p) => p.circular_id === 46103 && p.band === "i");
  const lcoG = pts.find((p) => p.circular_id === 46103 && p.band === "g");
  assert.ok(lcoR, "LCO Siding Spring r' must be extracted");
  assert.ok(lcoI, "LCO Siding Spring i' must be extracted");
  assert.ok(lcoG, "LCO Siding Spring g' must be extracted");
  assert.equal(lcoR.mag, 19.61);
  assert.equal(lcoI.mag, 19.33);
  assert.equal(lcoG.mag, 20.78);
  assert.equal(lcoR.dt_hours, 8.98);
  assert.equal(lcoI.dt_hours, 9.49);
  assert.equal(lcoG.dt_hours, 10.08);

  // 5. WFST (GCN 46104): g = 20.73 +/- 0.02
  const wfstPt = pts.find((p) => p.telescope === "WFST" && p.band === "g");
  assert.ok(wfstPt, "WFST g-band point must be extracted");
  assert.equal(wfstPt.mag, 20.73);
  assert.equal(wfstPt.mag_err, 0.02);
  assert.ok(
    Math.abs(wfstPt.dt_hours - 12.11) <= 0.05,
    `WFST dt expected ~12.11, got ${wfstPt.dt_hours}`
  );

  // 6. Panzhihua (GCN 46099): L = 20.23 +/- 0.15
  const panPt = pts.find((p) => p.telescope === "Panzhihua 60cm");
  assert.ok(panPt, "Panzhihua L-band point must be extracted");
  assert.equal(panPt.mag, 20.23);
  assert.equal(panPt.mag_err, 0.15);
  assert.equal(panPt.dt_hours, 12.19);

  // 7. Version conflict: GCN 46082 vs 46084
  const conflictPt = pts.find((p) => p.circular_id === 46082);
  const correctedPt = pts.find((p) => p.circular_id === 46084);
  assert.ok(conflictPt && correctedPt);
  assert.equal(conflictPt.version_conflict, true);
  assert.equal(correctedPt.version_conflict, false);

  // 8. 3-sigma Upper Limit: PKU 60cm GCN 46113
  const ulPt = pts.find((p) => p.circular_id === 46113 && p.band === "r");
  assert.ok(ulPt);
  assert.equal(ulPt.is_upper_limit, true);
  assert.equal(ulPt.limit_sigma, 3);
  assert.equal(ulPt.mag, 22.14);
  assert.equal(ulPt.mag_err, null);

  // 9. Feature zoom callouts contain $3\sigma$ LaTeX string
  assert.ok(ledger.feature_zoom.enabled);
  const ulCallout = ledger.feature_zoom.callouts.find((c) => c.text.includes("upper limit"));
  assert.ok(ulCallout);
  assert.ok(ulCallout.text.includes("$3\\sigma$"), "Callout text must format math as $3\\sigma$");
});

// =============================================================================
// Slice 3: Tiered Redshift Selection & Multi-Messenger Metadata
// =============================================================================
test("Slice 3: selectBestRedshift enforces spectroscopic > host > photometric > upper_limit hierarchy and conflict detection", () => {
  const records = [
    { z: 3.1, z_err: 0.15, type: "photometric", instrument: "GROND" },
    { z: 3.2, z_err: 0.05, type: "host", instrument: "VLT/MUSE" },
    { z: 3.27, z_err: 0.005, type: "spectroscopic", instrument: "NOT/ALFOSC" },
    { z: 4.5, z_err: null, type: "upper_limit", instrument: "UVOT" },
  ];

  const selection = selectBestRedshift(records);
  assert.ok(selection.best_redshift);
  assert.equal(selection.best_redshift.z, 3.27);
  assert.equal(selection.best_redshift.type, "spectroscopic");
  assert.equal(selection.best_redshift.instrument, "NOT/ALFOSC");
  assert.equal(selection.has_conflict, false);

  // Conflict detection: two top-tier spectroscopic values diverging > 0.05
  const conflictRecords = [
    { z: 3.27, type: "spectroscopic", instrument: "NOT/ALFOSC" },
    { z: 3.42, type: "spectroscopic", instrument: "Keck/LRIS" },
  ];
  const conflictResult = selectBestRedshift(conflictRecords);
  assert.equal(conflictResult.has_conflict, true);
});

test("Slice 3: extractDataFromCircular extracts EP-FXT X-ray flux metadata", async () => {
  const xrayCirc = {
    circularId: 46086,
    subject: "GRB 261029A: EP-FXT observation",
    submitter: "Kan",
    body: "EP-FXT began observation about 47 minutes after the burst. 0.5-10 keV flux = 2.822e-11 erg/cm2/s. Flux error = 1.28e-12 erg/cm2/s.",
  };

  const data = await extractDataFromCircular(xrayCirc);
  assert.ok(data.xray_points.length > 0);
  const xp = data.xray_points[0];
  assert.equal(xp.band, "0.5-10 keV");
  assert.equal(xp.flux_erg_cm2_s, 2.822e-11);
  assert.equal(xp.flux_err, 1.28e-12);
  assert.equal(xp.instrument, "EP-FXT");
});

// =============================================================================
// Slice 4: Incremental Cursor & 7-Day Inactivity Sunset
// =============================================================================
test("Slice 4: tracks last_circular_id cursor and evaluates 7-day inactivity sunset", () => {
  const circulars = [
    {
      circularId: 46071,
      subject: "Alert",
      createdOn: new Date("2026-10-29T01:27:03Z").getTime(),
      body: "Trigger",
    },
    {
      circularId: 46117,
      subject: "Refinement",
      createdOn: new Date("2026-10-30T21:20:00Z").getTime(),
      body: "Data",
    },
  ];

  const ledger = synthesizeEventLedger("grb-261029a", circulars);
  assert.equal(ledger.last_circular_id, 46117);
  assert.equal(ledger.circular_count, 2);

  // 1. Active: updated 2 days ago
  const twoDaysAgo = new Date("2026-11-01T21:20:00Z");
  assert.equal(shouldArchiveEvent("2026-10-30T21:20:00Z", twoDaysAgo, 7), false);

  // 2. Sunset: updated 8 days ago (> 7 days)
  const eightDaysAgo = new Date("2026-11-08T21:20:00Z");
  assert.equal(shouldArchiveEvent("2026-10-30T21:20:00Z", eightDaysAgo, 7), true);
});

// =============================================================================
// Slice 5: Sandboxed Light-Curve Plot Generation & Zero Workspace Leakage
// =============================================================================
test("Slice 5: gcn-plot.py renders publication-grade figure into sandboxed directory with zero workspace leakage", async (t) => {
  if (!hasPlotEnvironment) {
    t.skip("Skipping gcn-plot test: numpy or matplotlib not installed in python3 environment");
    return;
  }
  const ws = await createTemporaryWorkspace("gcn-plot-test-", t);

  const mockLedger = {
    primary_id: "GRB 261029A",
    aliases: ["AT 2026ahaw", "GOTO26LLT"],
    canonical_t0: {
      instrument: "Fermi/GBM",
      utc_iso: "2026-10-29T01:27:03.000Z",
    },
    best_redshift: {
      z: 3.27,
      type: "spectroscopic",
      instrument: "NOT/ALFOSC",
    },
    photometry_points: [
      {
        dt_hours: 0.2,
        band: "Clear/L",
        mag: 13.69,
        mag_err: 0.01,
        is_upper_limit: false,
        system: "AB",
      },
      { dt_hours: 1.56, band: "r", mag: 16.61, mag_err: 0.01, is_upper_limit: false, system: "AB" },
      { dt_hours: 8.98, band: "r", mag: 19.61, mag_err: 0.05, is_upper_limit: false, system: "AB" },
      {
        dt_hours: 18.0,
        band: "i",
        mag: 19.6,
        mag_err: null,
        is_upper_limit: false,
        discrepancy_note: "uncertainty not reported",
        time_approximate: true,
      },
      {
        dt_hours: 18.96,
        band: "r",
        mag: 20.37,
        mag_err: 0.06,
        is_upper_limit: false,
        telescope: "Liverpool",
        time_approximate: true,
      },
      {
        dt_hours: 34.32,
        band: "r",
        mag: 22.14,
        mag_err: null,
        is_upper_limit: true,
        limit_sigma: 3,
      },
    ],
    xray_points: [],
    feature_zoom: {
      enabled: true,
      bands: ["r", "i"],
      t_min_hours: 8.0,
      t_max_hours: 42.0,
      alpha_ref: 1.4,
      title: "Late-time plateau & rebrightening zoom",
      callouts: [
        { dt_hours: 18.0, mag: 19.6, text: "D50: ~19.6\nuncertainty not reported" },
        { dt_hours: 18.96, mag: 20.37, text: "Liverpool r\ntime approximate" },
        { dt_hours: 34.32, mag: 22.14, text: "$3\\sigma$ upper limits" },
      ],
    },
  };

  const inputJsonPath = join(ws.path, "event-ledger.json");
  const outputPngPath = join(ws.path, "test-figure.png");

  await writeFile(inputJsonPath, JSON.stringify(mockLedger, null, 2), "utf8");

  // Execute plotting script with injected paths
  await execFileAsync("python3", [
    "scripts/gcn-plot.py",
    "--input",
    inputJsonPath,
    "--output",
    outputPngPath,
  ]);

  assert.ok(existsSync(outputPngPath), "Figure PNG must exist in temporary sandbox");
  const fileStat = await stat(outputPngPath);
  assert.ok(fileStat.size > 20000, `Figure PNG should have valid size, got ${fileStat.size} bytes`);

  // Verify zero leakage to public directory
  assert.equal(existsSync(join(process.cwd(), "public", "test-figure.png")), false);
});

// =============================================================================
// Slice 6: SSOT Metadata Formatting Pure Functions
// =============================================================================
test("Slice 6: formatCanonicalT0Badge renders formatted badge or empty string", () => {
  assert.equal(
    formatCanonicalT0Badge({ instrument: "Fermi/GBM", utc_iso: "2026-10-29T01:27:03.000Z" }),
    "2026-10-29 01:27:03 UTC (Fermi/GBM)"
  );
  assert.equal(
    formatCanonicalT0Badge({ utc_iso: "2026-10-29T01:27:03.000Z" }),
    "2026-10-29 01:27:03 UTC"
  );
  assert.equal(formatCanonicalT0Badge(null), "");
  assert.equal(formatCanonicalT0Badge({ utc_iso: "invalid-date" }), "");
});

test("Slice 6: formatRedshiftBadge renders tiered authority badge with conflict flag", () => {
  assert.equal(
    formatRedshiftBadge({ z: 3.27, type: "spectroscopic", instrument: "NOT/ALFOSC" }),
    "z = 3.27 (spectroscopic · NOT/ALFOSC)"
  );
  assert.equal(
    formatRedshiftBadge({ z: 3.27, type: "spectroscopic", instrument: "NOT/ALFOSC" }, true),
    "z = 3.27 (spectroscopic · NOT/ALFOSC) [conflict]"
  );
  assert.equal(formatRedshiftBadge({ z: 2.1 }), "z = 2.1");
  assert.equal(formatRedshiftBadge(null), "");
  assert.equal(formatRedshiftBadge({ z: NaN }), "");
});

test("Slice 6: formatAliasList and formatMultiMessengerBadges render standard strings", () => {
  assert.equal(formatAliasList(["AT 2026ahaw", "GOTO26LLT"]), "AT 2026ahaw / GOTO26LLT");
  assert.equal(formatAliasList([]), "");
  assert.equal(formatAliasList(null), "");

  const mmBadges = formatMultiMessengerBadges([
    { type: "GW", instrument: "LIGO/Virgo", circular_id: 46070 },
    { type: "Neutrino", detector: "IceCube", circular_id: 46075 },
    "Custom Alert (GCN #46080)",
  ]);
  assert.deepEqual(mmBadges, [
    "GW: LIGO/Virgo (GCN #46070)",
    "Neutrino: IceCube (GCN #46075)",
    "Custom Alert (GCN #46080)",
  ]);
});

// =============================================================================
// Slice 7: Dynamic Version-Conflict Detection & Dynamic T0 Propagation
// =============================================================================
test("Slice 7: dynamically detects version conflicts from correction circulars without hardcoded IDs", () => {
  const circulars = [
    {
      circularId: 88801,
      subject: "GRB 990101A: Initial optical detection",
      submitter: "Telescope A",
      body: "r = 18.20 +/- 0.05 AB (mid-time 1.50 hr after the trigger)",
    },
    {
      circularId: 88802,
      subject: "GRB 990101A: Correction to GCN 88801 (updated calibration)",
      submitter: "Telescope A",
      body: "r = 18.45 +/- 0.05 AB (mid-time 1.50 hr after the trigger)",
    },
  ];

  const ledger = synthesizeEventLedger("grb-990101a", circulars);
  assert.ok(ledger);

  const supersededPoint = ledger.photometry_points.find((p) => p.circular_id === 88801);
  const correctedPoint = ledger.photometry_points.find((p) => p.circular_id === 88802);

  assert.ok(supersededPoint, "Point from 88801 must be extracted");
  assert.ok(correctedPoint, "Point from 88802 must be extracted");
  assert.equal(supersededPoint.version_conflict, true);
  assert.equal(supersededPoint.discrepancy_note, "version conflict");
  assert.equal(correctedPoint.version_conflict, false);
});

test("Slice 7: extractDeterministicPhotometry dynamically shifts dt_hours based on injected canonicalT0Iso", () => {
  const tableCircular = {
    circularId: 77701,
    subject: "GRB 990101A: ULL-ASTRO-MASTER observations with LCO at Siding Spring",
    submitter: "Observer",
    body: `
Date (UT, mid-time)       | filter  |  mag   | error |
------------------------------------------------------
2026-10-29 10:25:56           r'      19.61     0.05
    `,
  };

  // With T0 at 01:27:03 UTC -> dt = ~8.98 hours
  const pts1 = extractDeterministicPhotometry(tableCircular, {
    canonicalT0Iso: "2026-10-29T01:27:03.000Z",
  });
  assert.equal(pts1.length, 1);
  assert.equal(pts1[0].dt_hours, 8.98);

  // With T0 shifted by 4 hours to 05:25:56 UTC -> dt = 5.00 hours
  const pts2 = extractDeterministicPhotometry(tableCircular, {
    canonicalT0Iso: "2026-10-29T05:25:56.000Z",
  });
  assert.equal(pts2.length, 1);
  assert.equal(pts2[0].dt_hours, 5.0);
});

// =============================================================================
// Slice 8: Auto-Discovery Surveillance (discoverRecentGcnEvents)
// =============================================================================
test("Slice 8: discoverRecentGcnEvents filters transient candidates by volume and follow-up keywords", async () => {
  const mockArchiveHtml = `
    <html>
      <body>
        <!-- GRB 261101A has 5 circulars (meets minTotalCirculars = 5) -->
        <a href="/circulars/50001">GRB 261101A: Fermi trigger</a>
        <a href="/circulars/50002">GRB 261101A: Swift detection</a>
        <a href="/circulars/50003">GRB 261101A: Radio follow-up</a>
        <a href="/circulars/50004">GRB 261101A: X-ray afterglow</a>
        <a href="/circulars/50005">GRB 261101A: Refinement</a>

        <!-- AT 2026xyz has 2 circulars with optical/photometry keywords (meets minPhotometryCirculars = 2) -->
        <a href="/circulars/50006">AT 2026xyz: Optical counterpart discovery</a>
        <a href="/circulars/50007">AT 2026xyz: Photometry and upper limits</a>

        <!-- FRB 261102A has only 1 circular without optical follow-up (below both thresholds) -->
        <a href="/circulars/50008">FRB 261102A: CHIME alert notice</a>
      </body>
    </html>
  `;

  const mockFetch = async (url) => {
    assert.ok(url.includes("https://gcn.nasa.gov/circulars"));
    return {
      ok: true,
      status: 200,
      text: async () => mockArchiveHtml,
    };
  };

  const discovered = await discoverRecentGcnEvents({
    fetchFn: mockFetch,
    minPhotometryCirculars: 2,
    minTotalCirculars: 5,
  });

  assert.ok(
    discovered.includes("GRB 261101A"),
    "GRB 261101A must qualify via total circular count"
  );
  assert.ok(
    discovered.includes("AT 2026xyz"),
    "AT 2026xyz must qualify via optical photometry count"
  );
  assert.equal(discovered.includes("FRB 261102A"), false, "FRB 261102A must be filtered out");
});

// =============================================================================
// Slice 9: Expanded Photometry Formats & Empty Plot Suppression
// =============================================================================
test("Slice 9: extracts GIT tabular, MeerLICHT timed, and REM block photometry correctly", () => {
  const canonicalT0Iso = "2022-10-09T13:16:59.000Z";

  // GIT table
  const gitCirc = {
    circularId: 32662,
    subject: "GRB 221009A: GIT detection of the optical afterglow",
    body: `
-------------------------------------------------------------------
 JD (mid) | T_mid-T0(hrs) | Filter | Magnitude (AB) |
-------------------------------------------------------------------
2459862.18181 | 2.19 | g' | 17.66 +/- 0.07 |
2459862.18451 | 2.25 | r' | 16.16 +/- 0.07 |
-------------------------------------------------------------------
`,
  };
  const gitPts = extractDeterministicPhotometry(gitCirc, { canonicalT0Iso });
  assert.equal(gitPts.length, 2);
  assert.equal(gitPts[0].dt_hours, 2.19);
  assert.equal(gitPts[0].band, "g");
  assert.equal(gitPts[0].mag, 17.66);
  assert.equal(gitPts[0].telescope, "GIT");

  // MeerLICHT timed lines
  const mlCirc = {
    circularId: 32646,
    subject: "GRB 221009A: MeerLICHT observations",
    createdOn: new Date("2022-10-10T00:00:00Z").getTime(),
    body: `
Observations began at 17:49:44 UT on 2022 October 9.
u > 17.91 at 18:06:27 UT
g = 18.22 +/- 0.33 at 18:21:07 UT
r = 17.76 +/- 0.08 at 18:23:59 UT
`,
  };
  const mlPts = extractDeterministicPhotometry(mlCirc, { canonicalT0Iso });
  assert.ok(mlPts.length >= 2, "Must extract MeerLICHT detections and limits");
  const rPt = mlPts.find((p) => p.band === "r");
  assert.ok(rPt);
  assert.equal(rPt.mag, 17.76);
  assert.equal(rPt.telescope, "MeerLICHT");
  assert.equal(rPt.dt_hours > 5.0 && rPt.dt_hours < 5.2, true);

  // REM multi-line block
  const remCirc = {
    circularId: 32652,
    subject: "GRB 221009A: REM optical and NIR detection",
    body: `
The optical and NIR afterglow is detected. We derive:
r = 17.36 +/- 0.12
H = 12.21 +/- 0.04
at a mid time of t-t0 ~ 10.47 hours after the GBM trigger.
`,
  };
  const remPts = extractDeterministicPhotometry(remCirc, { canonicalT0Iso });
  assert.equal(remPts.length, 2);
  assert.equal(remPts[0].dt_hours, 10.47);
  assert.equal(remPts[0].telescope, "REM");
});

test("Slice 9: gcn-plot.py suppresses plot generation when photometry points are insufficient (< 2)", async (t) => {
  if (!hasPlotEnvironment) {
    t.skip("Skipping gcn-plot test: numpy or matplotlib not installed in python3 environment");
    return;
  }
  const sandbox = await createTemporaryWorkspace("gcn-suppress-test", t);
  const ledgerPath = join(sandbox.path, "test-event.json");
  const outputPath = join(sandbox.path, "test-event.png");

  // Event with 0 optical points and 1 X-ray point
  const zeroOpticalLedger = {
    primary_id: "GRB 261026A",
    canonical_t0: { instrument: "SVOM/ECLAIRs", utc_iso: "2026-10-26T06:09:37.000Z" },
    photometry_points: [],
    xray_points: [
      { dt_hours: 0.78, band: "0.5-10 keV", flux_erg_cm2_s: 2.8e-12, flux_err: 1.8e-13 },
    ],
  };

  await writeFile(ledgerPath, JSON.stringify(zeroOpticalLedger), "utf8");

  // Run gcn-plot.py
  const pythonScript = resolve("scripts/gcn-plot.py");
  await execFileAsync("python3", [pythonScript, "--input", ledgerPath, "--output", outputPath]);

  // Output file must NOT exist
  assert.equal(
    existsSync(outputPath),
    false,
    "gcn-plot.py must not generate an empty canvas when optical points < 2"
  );
});

test("Slice 10: trackEvent supports dryRun mode without writing files or mutating state", async (t) => {
  const sandbox = await createTemporaryWorkspace("gcn-dryrun-test", t);
  const mockFetch = async (url) => {
    if (url.includes("/circulars?query=")) {
      const html = '<a href="/circulars/99901">GRB 261101A: Discovery</a>';
      return {
        ok: true,
        text: async () => html,
      };
    }
    if (url.includes("/circulars/99901")) {
      return {
        ok: true,
        json: async () => ({
          circularId: 99901,
          subject: "GRB 261101A: Swift detection",
          createdOn: 1730500000000,
          body: "Observations began ~ 1.50 hours after the trigger.\nr = 19.50 +/- 0.05",
        }),
      };
    }
    return { ok: false, status: 404 };
  };

  const result = await trackEvent("GRB 261101A", {
    dataDir: sandbox.path,
    figuresDir: sandbox.path,
    fetchFn: mockFetch,
    generatePlot: true,
    dryRun: true,
  });

  assert.equal(result.dryRun, true);
  assert.equal(result.primary_id, "GRB 261101A");
  assert.equal(result.figurePath, null);
  assert.equal(result.ledger.photometry_points.length, 1);

  // Assert no files were created in dataDir/figuresDir
  const files = await readdir(sandbox.path);
  assert.equal(files.length, 0, "dryRun must not emit files to disk");
});

test("Slice 10: gcn-tracker-cli supports --dry-run and --inspect flags", async (t) => {
  const cliScript = resolve("scripts/gcn-tracker-cli.mjs");
  const { stdout } = await execFileAsync("node", [cliScript, "GRB 261026A", "--inspect"]);

  assert.match(stdout, /\[GCN Tracker CLI Inspect\] Target: GRB 261026A/);
  assert.match(stdout, /Primary ID:\s*GRB 261026A/);
  assert.match(stdout, /Photometry Points:\s*2/);
  assert.match(stdout, /Plot Eligible:\s*true/);
  assert.match(stdout, /Dry Run Mode:\s*true/);
});

test("Slice 11: extracts 4-column UVOT, white upper-limit tabular, and date-UT formats", () => {
  // 1. 4-column Swift/UVOT format (GCN 5255 for GRB 060614)
  const circular4Col = {
    circularId: 5255,
    subject: "GRB 060614: Swift/UVOT Observations",
    body: `
Filter   T_mid(s)    Exposure(s)    Mag   Err
    V       5753         189        19.54 0.30
    B       5143         196        19.91 0.21
  UVW1      4730         189        18.35 0.17
White       147          92        18.30 0.14
`,
  };
  const pts4Col = extractDeterministicPhotometry(circular4Col);
  assert.equal(pts4Col.length, 4);
  assert.equal(pts4Col[0].band, "v");
  assert.equal(pts4Col[0].mag, 19.54);
  assert.equal(pts4Col[0].mag_err, 0.3);
  assert.equal(pts4Col[3].band, "white");
  assert.equal(pts4Col[3].dt_hours, Math.round((147 / 3600) * 1000) / 1000);

  // 2. UVOT tabular with white and upper limits (GCN 33471 for GRB 230307A)
  const circularUvotTab = {
    circularId: 33471,
    subject: "GRB 230307A: Swift/UVOT detection",
    body: `
Filter      T_start(s) T_stop(s)   Exp(s)   Mag

white        99525      110441      2265     21.28 +/- 0.16
white       212899      420530      3418    >22.25
u            83621       88252       422    >20.44
`,
  };
  const ptsUvotTab = extractDeterministicPhotometry(circularUvotTab);
  assert.equal(ptsUvotTab.length, 3);
  assert.equal(ptsUvotTab[0].band, "white");
  assert.equal(ptsUvotTab[0].is_upper_limit, false);
  assert.equal(ptsUvotTab[0].mag, 21.28);
  assert.equal(ptsUvotTab[1].band, "white");
  assert.equal(ptsUvotTab[1].is_upper_limit, true);
  assert.equal(ptsUvotTab[1].mag, 22.25);
  assert.equal(ptsUvotTab[2].band, "u");
  assert.equal(ptsUvotTab[2].is_upper_limit, true);
  assert.equal(ptsUvotTab[2].mag, 20.44);

  // 3. Date-UT tabular format (GCN 2260 for GRB 030329)
  const circularDateUt = {
    circularId: 2260,
    subject: "GRB 030329: optical observations",
    body: `
Date  UT     R     err
05-20 21:45  21.65 0.28
05-21 21:20  21.41 0.06
`,
  };
  const ptsDateUt = extractDeterministicPhotometry(circularDateUt, {
    canonicalT0Iso: "2003-03-29T11:37:14.000Z",
  });
  assert.equal(ptsDateUt.length, 2);
  assert.equal(ptsDateUt[0].band, "R");
  assert.equal(ptsDateUt[0].mag, 21.65);
  assert.equal(ptsDateUt[0].mag_err, 0.28);
  assert.ok(ptsDateUt[0].dt_hours > 1000);
});

// Exact relevant excerpts from GCN 46622, 46624, 46625 v2 and 46629.
test("NOD-54: GRB 261229B discovery epoch is not a follow-up start or analysis window", async () => {
  const { readFile } = await import("node:fs/promises");
  const circulars = JSON.parse(
    await readFile(new URL("./fixtures/gcn-261229b.json", import.meta.url), "utf8")
  );
  for (const circular of circulars.slice(1)) {
    assert.equal((await extractDataFromCircular(circular)).trigger_candidate, null);
  }
  const ledger = synthesizeEventLedger("grb-261229b", circulars, {
    targetPrimaryId: "GRB 261229B",
  });
  assert.deepEqual(ledger.canonical_t0, {
    instrument: "SVOM/ECLAIRs",
    utc_iso: "2026-12-29T21:01:07.000Z",
    circular_id: 46622,
  });
});

test("NOD-54: distinct r/z and native Vega J use reported photometric midpoints", async () => {
  const { readFile } = await import("node:fs/promises");
  const circulars = JSON.parse(
    await readFile(new URL("./fixtures/gcn-261229b.json", import.meta.url), "utf8")
  );
  const pts = circulars.flatMap((c) =>
    extractDeterministicPhotometry(c, { canonicalT0Iso: "2026-12-29T21:01:07.000Z" })
  );
  const selected = pts.map(
    ({ circular_id, band, dt_hours, mag, mag_err, system, system_source }) => ({
      circular_id,
      band,
      dt_hours,
      mag,
      mag_err,
      system,
      system_source,
    })
  );
  assert.deepEqual(selected, [
    {
      circular_id: 46624,
      band: "r",
      dt_hours: 1.42,
      mag: 21.38,
      mag_err: 0.12,
      system: "AB",
      system_source: "inferred: Pan-STARRS DR1",
    },
    {
      circular_id: 46625,
      band: "J",
      dt_hours: 3.4,
      mag: 20.13,
      mag_err: 0.05,
      system: "Vega",
      system_source: "reported",
    },
    {
      circular_id: 46629,
      band: "z",
      dt_hours: 1.42,
      mag: 20.6,
      mag_err: 0.3,
      system: "AB",
      system_source: "reported",
    },
  ]);
});

test("NOD-54: later real discovery is retained and referenced instruments cannot hijack it", async () => {
  const data = await extractDataFromCircular({
    circularId: 1,
    subject: "GRB 261229B: SVOM detection",
    body: "At 2026-12-29T21:00:00 UT we were monitoring the field.\nAt 2026-12-29T21:01:07 UTC (T0), SVOM/ECLAIRs triggered and located GRB 261229B. Fermi/GBM followed up.",
  });
  assert.equal(data.trigger_candidate.utc_iso, "2026-12-29T21:01:07.000Z");
  assert.equal(data.trigger_candidate.instrument, "SVOM/ECLAIRs");
});

test("NOD-54: minute units and unknown systems are represented without guessing or duplication", () => {
  const points = extractDeterministicPhotometry({
    circularId: 2,
    subject: "Optical followup",
    body: "r = 18.21 +/- 0.10 (mid-time 90 minutes after the trigger)\nJ = 20.13 +/- 0.05 (Vega), at a mid-time of 3.4 hours after the trigger.",
  });
  assert.equal(points.length, 2);
  assert.equal(points[0].dt_hours, 1.5);
  assert.equal(points[0].system, null);
  assert.equal(points[0].system_source, "unspecified");
  assert.equal(points[1].dt_hours, 3.4);
  assert.equal(points[1].system, "Vega");
});

test("NOD-54: EP-FXT follow-up from GCN 46639 uses reported 16.06h start, never a default 47min", async () => {
  const circular = {
    circularId: 46639,
    subject: "GRB 261229B: EP-FXT observations",
    body: "Our observation began at 13:04:30 UTC on 2026-12-30, about 16.06 hours after the trigger, with an exposure of 2956 s per module.\nLocalization error radius = 10 arcsec 0.5-10 keV\nFlux = 3.99e-13 erg/cm^ 2/s\nFlux error = 5.73e-14 erg/cm^2/s (1 sigma)",
  };
  const data = await extractDataFromCircular(circular);
  assert.equal(data.xray_points[0].dt_hours, 16.06);
  assert.equal(data.xray_points[0].time_approximate, true);
  const missingTime = { ...circular, body: circular.body.split("\n").slice(1).join("\n") };
  assert.deepEqual((await extractDataFromCircular(missingTime)).xray_points, []);
});
