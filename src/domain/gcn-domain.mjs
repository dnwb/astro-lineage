/**
 * src/domain/gcn-domain.mjs
 *
 * Domain Logic & Pure Functions for Transient Event Tracking and Zero-Homogenization GCN Photometry.
 * Architecture Blueprint: docs/adr/0083-first-class-transient-events-and-zero-homogenization-gcn-photometry.md
 * Domain Glossary: CONTEXT.md (§ Transient Event Tracking & GCN Surveillance)
 */

import { extractTransientIdentifiers, parseTransientEpoch } from "./academic-domain.mjs";

/**
 * Normalizes a transient primary identifier into a canonical URL- and filesystem-safe slug.
 * e.g., "GRB 261029A" -> "grb-261029a", "AT 2026ahaw" -> "at-2026ahaw".
 *
 * @param {string} primaryId
 * @returns {string}
 */
export function normalizeEventSlug(primaryId) {
  if (!primaryId || typeof primaryId !== "string") return "";
  return primaryId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Instrument authority score ranking for resolving canonical burst trigger epoch T0.
 * Hierarchy: GW > Fermi/GBM > Swift/BAT > SVOM/ECLAIRs > EP/WXT > GECAM > other.
 */
export const T0_INSTRUMENT_AUTHORITY = [
  { regex: /\b(?:GW|LIGO|Virgo|KAGRA)\b/i, score: 100, label: "GW" },
  { regex: /\b(?:Fermi(?:\/GBM)?|GBM)\b/i, score: 90, label: "Fermi/GBM" },
  { regex: /\b(?:Swift(?:\/BAT)?|BAT)\b/i, score: 80, label: "Swift/BAT" },
  { regex: /\b(?:HETE(?:-2)?)\b/i, score: 75, label: "HETE-2" },
  { regex: /\b(?:SVOM(?:\/ECLAIRs)?|ECLAIRs)\b/i, score: 70, label: "SVOM/ECLAIRs" },
  { regex: /\b(?:EP(?:\/WXT)?|Einstein\s*Probe|WXT)\b/i, score: 60, label: "EP/WXT" },
  { regex: /\b(?:Konus(?:-Wind)?)\b/i, score: 55, label: "Konus-Wind" },
  { regex: /\b(?:GECAM(?:-[A-Z])?)\b/i, score: 50, label: "GECAM" },
];

/**
 * Resolves the canonical trigger epoch T0 from a list of trigger candidates.
 *
 * @param {Array<{ instrument: string, utc_iso: string, circular_id?: number|string }>} candidates
 * @returns {{ instrument: string, utc_iso: string, circular_id?: number|string } | null}
 */
export function resolveCanonicalT0(candidates = []) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;

  const valid = candidates
    .filter((c) => c && c.utc_iso && !Number.isNaN(new Date(c.utc_iso).getTime()))
    .map((c) => {
      const inst = String(c.instrument || "").trim();
      let score = 10;
      let matchedLabel = inst || "Unknown";
      for (const rule of T0_INSTRUMENT_AUTHORITY) {
        if (rule.regex.test(inst)) {
          score = rule.score;
          matchedLabel = rule.label;
          break;
        }
      }
      return {
        candidate: c,
        score,
        matchedLabel,
        epochMs: new Date(c.utc_iso).getTime(),
      };
    });

  if (valid.length === 0) return null;

  // Sort descending by authority score, then ascending by earliest epoch timestamp
  valid.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.epochMs - b.epochMs;
  });

  const best = valid[0];
  return {
    instrument: best.matchedLabel,
    utc_iso: new Date(best.candidate.utc_iso).toISOString(),
    circular_id:
      best.candidate.circular_id != null ? Number(best.candidate.circular_id) : undefined,
  };
}

/**
 * Hierarchy for primary identifier determination:
 * GW > GRB > EP > SN > AT > FRB > other.
 */
const TYPE_PRIORITY = {
  GW: 100,
  GRB: 90,
  EP: 80,
  SN: 70,
  AT: 60,
  FRB: 50,
  SGR: 40,
  SWIFT: 30,
};

function getIdentifierType(id) {
  const upper = id.toUpperCase();
  if (upper.startsWith("GW")) return "GW";
  if (upper.startsWith("GRB")) return "GRB";
  if (upper.startsWith("EP")) return "EP";
  if (upper.startsWith("SN")) return "SN";
  if (upper.startsWith("AT")) return "AT";
  if (upper.startsWith("FRB")) return "FRB";
  if (upper.startsWith("SGR")) return "SGR";
  if (upper.startsWith("SWIFT")) return "SWIFT";
  return "OTHER";
}

/**
 * Canonicalizes transient identifiers to standard IAU/GCN spacing and casing.
 * e.g., "GRB261029A" -> "GRB 261029A"
 *       "AT 2026AHAW" -> "AT 2026ahaw"
 *       "AT2026ahaw" -> "AT 2026ahaw"
 *       "SN2024abc" -> "SN 2024abc"
 *       "SN 2024ABC" -> "SN 2024abc"
 *       "EP240414a" -> "EP 240414a"
 *       "GOTO26LLT" -> "GOTO26LLT"
 *       "GW170817" -> "GW170817"
 *
 * @param {string} rawId
 * @returns {string}
 */
export function canonicalizeTransientId(rawId) {
  if (!rawId || typeof rawId !== "string") return "";
  const trimmed = rawId.trim();

  // 1. GRB: GRB 261029A or GRB261029A
  const grbMatch = trimmed.match(/^GRB\s*(\d{6}[A-Za-z]?)$/i);
  if (grbMatch) {
    return `GRB ${grbMatch[1].toUpperCase()}`;
  }

  // 2. AT: AT 2026ahaw or AT2026AHAW
  const atMatch = trimmed.match(/^AT\s*(\d{4})\s*([A-Za-z]{1,4})$/i);
  if (atMatch) {
    return `AT ${atMatch[1]}${atMatch[2].toLowerCase()}`;
  }

  // 3. SN: SN 2024abc or SN2024ABC
  const snMatch = trimmed.match(/^SN\s*(\d{4})\s*([A-Za-z]{1,4})$/i);
  if (snMatch) {
    return `SN ${snMatch[1]}${snMatch[2].toLowerCase()}`;
  }

  // 4. EP: EP 240414a or EP240414a or EP J223759.5+531421
  const epMatch = trimmed.match(/^EP\s*(\d{6}[A-Za-z]?)$/i);
  if (epMatch) {
    return `EP ${epMatch[1].toLowerCase()}`;
  }
  const epCoordMatch = trimmed.match(/^EP\s*(J\d{6}(?:\.\d)?[+-]\d{4,6})$/i);
  if (epCoordMatch) {
    return `EP ${epCoordMatch[1].toUpperCase()}`;
  }

  // 5. GW: GW 170817 or GW170817
  const gwMatch = trimmed.match(/^GW\s*(\d{6}[A-Za-z]?)$/i);
  if (gwMatch) {
    return `GW${gwMatch[1]}`;
  }

  // 6. FRB: FRB 20220610A or FRB20220610A
  const frbMatch = trimmed.match(/^FRB\s*(\d{6,8}[A-Za-z]?)$/i);
  if (frbMatch) {
    return `FRB ${frbMatch[1].toUpperCase()}`;
  }

  // 7. GOTO: GOTO26LLT
  const gotoMatch = trimmed.match(/^GOTO\s*(\d{2}[A-Za-z]+)$/i);
  if (gotoMatch) {
    return `GOTO${gotoMatch[1].toUpperCase()}`;
  }

  // 8. Swift J-coordinate: Swift J1913.1+1946
  const swiftMatch = trimmed.match(/^Swift\s*(J\d{4,6}(?:\.\d+)?[+-]\d{4,6})$/i);
  if (swiftMatch) {
    return `Swift ${swiftMatch[1].toUpperCase()}`;
  }

  return trimmed.replace(/\s+/g, " ");
}

/**
 * Key for deduplicating transient identifiers that only differ by spacing or casing.
 * e.g., "GRB 261029A" and "GRB261029A" -> "GRB261029A"
 *       "AT 2026ahaw" and "AT2026AHAW" -> "AT2026AHAW"
 *
 * @param {string} id
 * @returns {string}
 */
export function getTransientDedupeKey(id) {
  if (!id || typeof id !== "string") return "";
  return id.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildIdMatchPattern(canonicalId) {
  const escaped = escapeRegExp(canonicalId.trim());
  // Allow optional/flexible whitespace where canonical ID has spaces or between prefix and digits
  return escaped
    .replace(/\\ /g, "\\s*")
    .replace(/^(GRB|EP|SN|AT|FRB|GW|SGR|GOTO|Swift)/i, "$1\\s*");
}

function extractYearFromId(id) {
  const epoch = parseTransientEpoch(id);
  if (epoch) {
    const yearMatch = epoch.match(/^(\d{4})/);
    if (yearMatch) return Number(yearMatch[1]);
  }
  const gotoMatch = id.match(/^GOTO\s*(\d{2})/i);
  if (gotoMatch) {
    const yy = Number(gotoMatch[1]);
    return (yy > 50 ? 1900 : 2000) + yy;
  }
  return null;
}

function extractYymmddFromId(id) {
  const epoch = parseTransientEpoch(id);
  if (epoch && /^\d{4}-\d{2}-\d{2}$/.test(epoch)) {
    return epoch.slice(2).replace(/-/g, "");
  }
  return null;
}

const EXCLUSIVE_EVENT_TYPES = new Set(["GRB", "GW", "FRB", "SGR"]);
const CROSS_FACILITY_TYPES = new Set(["GRB", "GW", "EP", "SWIFT"]);

/**
 * Checks physical/class/epoch compatibility between primaryId and candidateId.
 */
function isEpochAndClassCompatible(primaryId, candidateId) {
  const primType = getIdentifierType(primaryId);
  const candType = getIdentifierType(candidateId);

  // Two distinct GRBs, GWs, FRBs, or SGRs are different astrophysical events
  if (primType === candType && EXCLUSIVE_EVENT_TYPES.has(primType)) {
    return false;
  }

  // Optical SN/AT/GOTO counterparts must be within ±1 year of the primary trigger
  if (candType === "SN" || candType === "AT" || candType === "OTHER") {
    const primYear = extractYearFromId(primaryId);
    const candYear = extractYearFromId(candidateId);
    if (primYear && candYear && Math.abs(candYear - primYear) > 1) {
      return false;
    }
  }

  return true;
}

const COMPARISON_CONTEXT_PATTERNS = [
  /\bprevious\s+records?\b/i,
  /\brecord\s+(?:was|is|from|of)\b/i,
  /\bcompar(?:ed|ing|ison)\s+(?:to|with)\b/i,
  /\bsimilar\b[^.\n]{0,80}\bas\b/i,
  /\b(?:as|like)\s+(?:those\s+)?(?:present|seen|observed)\s+in\b/i,
  /\banalog(?:ous|ue)?\s+(?:to|of|with)\b/i,
  /\breminiscent\s+of\b/i,
  /\b(?:prototype|template)\b/i,
  /\b(?:brighter|fainter|luminous|energetic|closer|more\s+distant)\s+than\b/i,
  /\bpreviously\s+observed\s+in\b/i,
  /\bother\s+(?:GRBs?|bursts?|events?|supernovae|SNe|transients?)\s+(?:such\s+as|like|including)\b/i,
];

function hasComparisonContext(windowText, candPattern) {
  if (COMPARISON_CONTEXT_PATTERNS.some((re) => re.test(windowText))) {
    return true;
  }
  const likeRe = new RegExp(`\\b(?:like|unlike|than|as\\s+in)\\s+${candPattern}\\b`, "i");
  return likeRe.test(windowText);
}

function hasPositiveSameEventEvidence(windowText, primPattern, candPattern) {
  const coDesignationPatterns = [
    new RegExp(`\\b${primPattern}\\s*(?:or|\\/|\\=|aka|,?\\s*also\\s+known\\s+as)\\s*${candPattern}\\b`, "i"),
    new RegExp(`\\b${candPattern}\\s*(?:or|\\/|\\=|aka|,?\\s*also\\s+known\\s+as)\\s*${primPattern}\\b`, "i"),
    new RegExp(`\\b${primPattern}\\s*\\(\\s*${candPattern}\\s*\\)`, "i"),
    new RegExp(`\\b${candPattern}\\s*\\(\\s*${primPattern}\\s*\\)`, "i"),
    new RegExp(
      `\\b(?:also\\s+(?:known|designated|named|cataloged|catalogued|reported)|(?:initially|originally|previously|first)\\s+(?:designated|named|reported|identified|cataloged|discovered)|aka)\\s+(?:as\\s+)?${candPattern}\\b`,
      "i"
    ),
    new RegExp(`\\bsame\\s+(?:event|source|burst|transient|object)\\s+(?:as\\s+)?${candPattern}\\b`, "i"),
  ];
  if (coDesignationPatterns.some((re) => re.test(windowText))) {
    return true;
  }

  const counterpartPatterns = [
    new RegExp(
      `\\b(?:optical|x-?ray|radio|nir|ir|uv|afterglow|transient|host)?\\s*counterpart\\b[^.\\n]{0,120}\\b${candPattern}\\b`,
      "i"
    ),
    new RegExp(
      `\\b${candPattern}\\b[^.\\n]{0,60}\\b(?:is|was)\\s+(?:the\\s+)?(?:optical|x-?ray|radio|afterglow)?\\s*counterpart\\b`,
      "i"
    ),
    new RegExp(
      `\\b(?:associated|host|underlying)\\s+(?:supernova|sn|kilonova|kn|transient|afterglow|grb|event)\\b[^.\\n]{0,80}\\b${candPattern}\\b`,
      "i"
    ),
    new RegExp(`\\b${candPattern}\\b[^.\\n]{0,60}\\bassociated\\s+with\\s+${primPattern}\\b`, "i"),
    new RegExp(
      `\\b(?:GOTO|ZTF|ATLAS|Pan-STARRS|MASTER|MeerLICHT|Swift|EP)\\s+(?:candidate|trigger|source|transient)\\s+${candPattern}\\b`,
      "i"
    ),
  ];
  return counterpartPatterns.some((re) => re.test(windowText));
}

function getLocalSentenceWindow(text, matchIndex, matchLength) {
  // Walk backward to nearest sentence/paragraph boundary within 220 chars
  const minStart = Math.max(0, matchIndex - 220);
  const before = text.slice(minStart, matchIndex);
  const prevBreak = before.search(/(?:\n\s*\n|(?<!\d)\.(?!\d)\s+)[^.]*$/);
  const start = prevBreak >= 0 ? minStart + prevBreak : minStart;

  const maxEnd = Math.min(text.length, matchIndex + matchLength + 160);
  const after = text.slice(matchIndex + matchLength, maxEnd);
  const nextBreak = after.search(/(?:\n\s*\n|(?<!\d)\.(?!\d)\s+)/);
  const end = nextBreak >= 0 ? matchIndex + matchLength + nextBreak + 1 : maxEnd;

  return text.slice(start, end);
}

/**
 * Stage 1: Extracts, canonicalizes, and deduplicates all candidate transient identifiers
 * from circular subject and body text without judging same-event identity.
 *
 * @param {string} [subject]
 * @param {string} [body]
 * @param {string|null} [preferredPrimaryId]
 * @returns {string[]}
 */
export function extractEventIdentifierCandidates(
  subject = "",
  body = "",
  preferredPrimaryId = null
) {
  const combined = `${subject || ""}\n${body || ""}`;
  const rawFound = extractTransientIdentifiers(combined);

  // Also check for GOTO candidates if mentioned as transient counterpart
  const gotoMatches = combined.matchAll(/\b(GOTO\s*\d{2}[a-z]+)\b/gi);
  for (const m of gotoMatches) {
    rawFound.push(m[1]);
  }

  if (preferredPrimaryId && typeof preferredPrimaryId === "string") {
    rawFound.unshift(preferredPrimaryId);
  }

  // Deduplicate and canonicalize
  const idMap = new Map(); // dedupeKey -> canonicalId
  for (const raw of rawFound) {
    const canonical = canonicalizeTransientId(raw);
    const key = getTransientDedupeKey(canonical);
    if (!key) continue;
    if (!idMap.has(key)) {
      idMap.set(key, canonical);
    }
  }

  const found = Array.from(idMap.values());
  if (found.length === 0) return [];

  const subjectIds = extractTransientIdentifiers(subject).map(canonicalizeTransientId);
  const preferredKey = preferredPrimaryId ? getTransientDedupeKey(preferredPrimaryId) : null;

  found.sort((a, b) => {
    if (preferredKey) {
      const keyA = getTransientDedupeKey(a);
      const keyB = getTransientDedupeKey(b);
      if (keyA === preferredKey) return -1;
      if (keyB === preferredKey) return 1;
    }

    const typeA = getIdentifierType(a);
    const typeB = getIdentifierType(b);
    const prioA = TYPE_PRIORITY[typeA] || 10;
    const prioB = TYPE_PRIORITY[typeB] || 10;

    const inSubjA = subjectIds.includes(a) ? 15 : 0;
    const inSubjB = subjectIds.includes(b) ? 15 : 0;

    if (prioB + inSubjB !== prioA + inSubjA) {
      return prioB + inSubjB - (prioA + inSubjA);
    }
    return a.localeCompare(b);
  });

  return found;
}

/**
 * Stage 2: Judges whether a candidate identifier is an alias/counterpart of primaryId
 * in the given circular context, rejecting historical comparisons and unrelated mentions.
 *
 * @param {string} primaryId
 * @param {string} candidateId
 * @param {{ subject?: string, body?: string }} [context]
 * @returns {boolean}
 */
export function isSameEventAlias(primaryId, candidateId, { subject = "", body = "" } = {}) {
  if (!primaryId || !candidateId) return false;

  const primaryKey = getTransientDedupeKey(primaryId);
  const candKey = getTransientDedupeKey(candidateId);
  if (!primaryKey || !candKey || primaryKey === candKey) return false;

  if (!isEpochAndClassCompatible(primaryId, candidateId)) {
    return false;
  }

  const primPattern = buildIdMatchPattern(primaryId);
  const candPattern = buildIdMatchPattern(candidateId);
  const primRe = new RegExp(`\\b${primPattern}\\b`, "i");
  const candRe = new RegExp(`\\b${candPattern}\\b`, "i");

  // 1. Check subject lines individually for co-designation
  for (const line of String(subject || "").split(/\r?\n/)) {
    if (!candRe.test(line)) continue;
    if (hasComparisonContext(line, candPattern)) continue;
    if (hasPositiveSameEventEvidence(line, primPattern, candPattern)) {
      return true;
    }
    // Both primary and counterpart/cross-facility ID in the same subject line without comparison phrasing
    if (primRe.test(line)) {
      return true;
    }
  }

  // 2. Check body occurrences in local sentence windows
  const bodyStr = String(body || "");
  const candGlobalRe = new RegExp(`\\b${candPattern}\\b`, "gi");
  const primYymmdd = extractYymmddFromId(primaryId);
  const candYymmdd = extractYymmddFromId(candidateId);
  const primType = getIdentifierType(primaryId);
  const candType = getIdentifierType(candidateId);
  const isSameDayCrossFacility =
    primYymmdd &&
    candYymmdd &&
    primYymmdd === candYymmdd &&
    primType !== candType &&
    CROSS_FACILITY_TYPES.has(primType) &&
    CROSS_FACILITY_TYPES.has(candType);

  let match;
  while ((match = candGlobalRe.exec(bodyStr)) !== null) {
    const windowText = getLocalSentenceWindow(bodyStr, match.index, match[0].length);
    if (hasComparisonContext(windowText, candPattern)) {
      continue;
    }
    if (hasPositiveSameEventEvidence(windowText, primPattern, candPattern)) {
      return true;
    }
    if (isSameDayCrossFacility) {
      return true;
    }
  }

  return false;
}

/**
 * Filters candidate identifiers down to verified same-event aliases of primaryId.
 *
 * @param {string} primaryId
 * @param {string[]} candidates
 * @param {{ subject?: string, body?: string }} [context]
 * @returns {string[]}
 */
export function filterSameEventAliases(primaryId, candidates = [], context = {}) {
  const primaryKey = getTransientDedupeKey(primaryId);
  return candidates.filter(
    (id) =>
      getTransientDedupeKey(id) !== primaryKey &&
      isSameEventAlias(primaryId, id, context)
  );
}

/**
 * Unifies transient aliases and extracts primary transient event identifier from circular text.
 * Splits candidate extraction from same-event judgment so comparisons/analogues are excluded.
 *
 * @param {string} subject
 * @param {string} body
 * @param {string} [preferredPrimaryId]
 * @returns {{ primary_id: string, aliases: string[], all_ids: string[] }}
 */
export function unifyEventAliases(subject = "", body = "", preferredPrimaryId = null) {
  const candidates = extractEventIdentifierCandidates(subject, body, preferredPrimaryId);
  if (candidates.length === 0) {
    return { primary_id: "", aliases: [], all_ids: [] };
  }

  const primary_id = candidates[0];
  const aliases = filterSameEventAliases(primary_id, candidates.slice(1), { subject, body });

  return {
    primary_id,
    aliases,
    all_ids: [primary_id, ...aliases],
  };
}

/**
 * Computes observer-frame elapsed time delta in hours (dt = T - T0).
 *
 * @param {string} [obsUtcIso]
 * @param {string} [canonicalT0Iso]
 * @param {number|string} [reportedDeltaHours]
 * @returns {number | null}
 */
export function computeObserverDeltaHours(obsUtcIso, canonicalT0Iso, reportedDeltaHours) {
  if (
    reportedDeltaHours !== undefined &&
    reportedDeltaHours !== null &&
    reportedDeltaHours !== ""
  ) {
    const val = Number(reportedDeltaHours);
    if (Number.isFinite(val) && val >= 0) {
      return Math.round(val * 10000) / 10000;
    }
  }

  if (!obsUtcIso || !canonicalT0Iso) return null;

  const tObs = new Date(obsUtcIso).getTime();
  const t0 = new Date(canonicalT0Iso).getTime();

  if (Number.isNaN(tObs) || Number.isNaN(t0)) return null;

  const diffHours = (tObs - t0) / (1000 * 3600);
  if (diffHours < 0) return null;

  return Math.round(diffHours * 10000) / 10000;
}

/**
 * Hierarchy for tiered redshift evidentiary authority:
 * spectroscopic > host > photometric > upper_limit.
 */
export const REDSHIFT_TYPE_AUTHORITY = {
  spectroscopic: 4,
  host: 3,
  photometric: 2,
  upper_limit: 1,
};

/**
 * Selects the best redshift record according to evidentiary authority and detects conflicts.
 *
 * @param {Array<{ circular_id?: number|string, z: number, z_err?: number|null, type: string, instrument?: string, note?: string }>} records
 * @returns {{ best_redshift: any, has_conflict: boolean, records: any[] }}
 */
export function selectBestRedshift(records = []) {
  if (!Array.isArray(records) || records.length === 0) {
    return { best_redshift: null, has_conflict: false, records: [] };
  }

  const valid = records
    .filter((r) => r && typeof r.z === "number" && !Number.isNaN(r.z) && r.z >= 0)
    .map((r) => {
      const typeKey = String(r.type || "photometric")
        .toLowerCase()
        .trim();
      const rank = REDSHIFT_TYPE_AUTHORITY[typeKey] || 2;
      return { ...r, type: typeKey, rank };
    });

  if (valid.length === 0) {
    return { best_redshift: null, has_conflict: false, records: [] };
  }

  // Sort descending by rank, then ascending by uncertainty if available
  valid.sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank;
    const errA = a.z_err != null ? Number(a.z_err) : Infinity;
    const errB = b.z_err != null ? Number(b.z_err) : Infinity;
    return errA - errB;
  });

  const best = valid[0];
  const topRank = best.rank;

  // Conflict detection: if multiple records have topRank and differ by > 0.05
  let has_conflict = false;
  const topRankRecords = valid.filter((r) => r.rank === topRank);
  if (topRankRecords.length > 1) {
    for (let i = 1; i < topRankRecords.length; i++) {
      if (Math.abs(topRankRecords[i].z - best.z) > 0.05) {
        has_conflict = true;
        break;
      }
    }
  }

  return {
    best_redshift: {
      z: best.z,
      z_err: best.z_err != null ? best.z_err : null,
      type: best.type,
      instrument: best.instrument || "",
      circular_id: best.circular_id != null ? Number(best.circular_id) : undefined,
      note: best.note || "",
    },
    has_conflict,
    records: valid.map(({ rank, ...rest }) => rest),
  };
}

/**
 * Fast deterministic regex pre-filter to identify GCN circulars containing
 * photometry, upper limits, X-ray flux, radio flux density, redshift, or multi-messenger data.
 *
 * @param {string} [subject=""]
 * @param {string} [body=""]
 * @returns {boolean}
 */
export function isPhotometryOrFollowupCandidate(subject = "", body = "") {
  const text = `${subject || ""}\n${body || ""}`;

  const patterns = [
    /\b(?:mag|magnitude|magnitudes|AB|Vega)\b/i,
    /\b(?:upper\s*limit|upper\s*limits|non-detection|limiting\s*magnitude)\b/i,
    /\b(?:filter|band|filters|bands)\b/i,
    /\b[ugrizJHKL]\s*(?:[-=~>]|band|filter|\b)/i,
    /\b(?:flux|fluxes|erg\s*\/?\s*cm|keV|mJy|uJy|microJy)\b/i,
    /\b(?:redshift|z\s*=\s*\d|spectr|absorption\s*feature|emission\s*line)\b/i,
    /\b(?:radio|x-ray|infrared|optical|counterpart|photometry)\b/i,
    /\b(?:trigger|triggered|T0|burst\s*detection|initial\s*alert)\b/i,
  ];

  return patterns.some((p) => p.test(text));
}

/**
 * Evaluates the 7-day inactivity sunset rule for transient event surveillance.
 *
 * @param {string|Date} lastUpdatedUtc
 * @param {Date} [now=new Date()]
 * @param {number} [sunsetDays=7]
 * @returns {boolean}
 */
export function shouldArchiveEvent(lastUpdatedUtc, now = new Date(), sunsetDays = 7) {
  if (!lastUpdatedUtc) return false;
  const updateTime = new Date(lastUpdatedUtc).getTime();
  const refTime = new Date(now).getTime();
  if (Number.isNaN(updateTime) || Number.isNaN(refTime)) return false;

  const diffMs = refTime - updateTime;
  const sunsetMs = sunsetDays * 24 * 3600 * 1000;
  return diffMs >= sunsetMs;
}

/**
 * Formats canonical burst trigger epoch T0 and instrument as a presentation badge.
 * e.g., "2026-10-29 01:27:03 UTC (Fermi/GBM)" or "" if missing/invalid.
 *
 * @param {{ instrument?: string, utc_iso?: string } | null} canonicalT0
 * @returns {string}
 */
export function formatCanonicalT0Badge(canonicalT0) {
  if (!canonicalT0 || !canonicalT0.utc_iso) return "";
  const d = new Date(canonicalT0.utc_iso);
  if (Number.isNaN(d.getTime())) return "";
  const iso = d.toISOString();
  const timePart = iso.slice(0, 19).replace("T", " ");
  const inst = canonicalT0.instrument ? ` (${canonicalT0.instrument})` : "";
  return `${timePart} UTC${inst}`;
}

/**
 * Formats tiered best redshift and observational authority as a presentation badge.
 * e.g., "z = 3.27 (spectroscopic · NOT/ALFOSC)" (appending " [conflict]" if hasConflict), or "" if missing.
 *
 * @param {{ z: number, z_err?: number|null, type?: string, instrument?: string } | null} bestRedshift
 * @param {boolean} [hasConflict=false]
 * @returns {string}
 */
export function formatRedshiftBadge(bestRedshift, hasConflict = false) {
  if (!bestRedshift || typeof bestRedshift.z !== "number" || Number.isNaN(bestRedshift.z)) {
    return "";
  }
  const details = [bestRedshift.type, bestRedshift.instrument].filter(Boolean).join(" · ");
  const base = details ? `z = ${bestRedshift.z} (${details})` : `z = ${bestRedshift.z}`;
  return hasConflict ? `${base} [conflict]` : base;
}

/**
 * Formats secondary transient alias identifiers for headings or badges.
 * e.g., "AT 2026ahaw / GOTO26LLT" or "" if empty.
 *
 * @param {string[]} aliases
 * @returns {string}
 */
export function formatAliasList(aliases) {
  if (!Array.isArray(aliases) || aliases.length === 0) return "";
  const filtered = aliases.filter((a) => a && typeof a === "string" && a.trim().length > 0);
  return filtered.join(" / ");
}

/**
 * Formats multi-messenger associations into badge strings.
 * e.g., ["GW: LIGO/Virgo (GCN #...)", "Neutrino: IceCube (GCN #...)"]
 *
 * @param {Array<string | { type?: string, detector?: string, instrument?: string, circular_id?: number|string }>} multiMessenger
 * @returns {string[]}
 */
export function formatMultiMessengerBadges(multiMessenger = []) {
  if (!Array.isArray(multiMessenger) || multiMessenger.length === 0) return [];
  return multiMessenger
    .map((m) => {
      if (!m) return "";
      if (typeof m === "string") return m.trim();
      const type = m.type || m.messenger || "Multi-Messenger";
      const inst = m.detector || m.instrument || m.facility || "";
      const cid = m.circular_id != null ? ` (GCN #${m.circular_id})` : "";
      if (inst) {
        return `${type}: ${inst}${cid}`;
      }
      return `${type}${cid}`;
    })
    .filter(Boolean);
}
