import test from "node:test";
import assert from "node:assert/strict";
import {
  SCIENTIFIC_TAGS,
  TRANSIENT_IDENTIFIER_PATTERNS,
  extractTransientIdentifiers,
  matchScientificTags,
  DETERMINISTIC_SKIP_RULES,
  OWN_DIRECTION_TOPICS,
  OWN_DIRECTION_SCOPE_TEXT,
  CORE_DOMAIN_SCOPE_TEXT,
  MUST_READ_CRITERIA,
  MUST_READ_CRITERIA_TEXT,
  PRIORITY_DEFINITIONS_TEXT,
  ABSTRACT_STAGE_PRIORITY_RULE_TEXT,
  formatCausalContextGuidance,
  classifyOwnDirection,
  classifyNonGoal,
  evaluateScreeningPolicy,
  formatDomainCriteriaBlock,
  NON_GOAL_RULES,
  NON_GOALS_TEXT,
  PRIMARY_QUESTION_KINDS,
  ASTROPHYSICS_SYSTEM_PROMPT,
  formatAnnouncementInBeijing,
  parseTransientEpoch,
  normalizeStructuredClaim,
  deriveFigurePhysicalCore,
  formatWeekIdZh,
  formatWeekIdEn,
  groupPicksByTheme,
  formatSystemTime,
  formatScientificEpoch,
  formatWorkBibTeX,
  formatAuthorList,
} from "../src/domain/academic-domain.mjs";

test("academic-domain: extractTransientIdentifiers parses standard transient names", () => {
  assert.ok(SCIENTIFIC_TAGS.length > 5);
  assert.ok(TRANSIENT_IDENTIFIER_PATTERNS.length > 3);
  const sample =
    "Follow-up of GRB 250419A and early optical observation of SN 2024ggi with AT2018hyz and FRB 20240114A. Also GW170817, SGR 1935+2154, and Swift J1913.1+1946 at 4000 AA and at 1280 MHz.";
  const identifiers = extractTransientIdentifiers(sample);

  assert.ok(identifiers.includes("GRB 250419A"));
  assert.ok(identifiers.includes("SN 2024GGI"));
  assert.ok(identifiers.includes("AT 2018HYZ") || identifiers.includes("AT2018HYZ"));
  assert.ok(identifiers.includes("FRB 20240114A"));
  assert.ok(identifiers.includes("GW170817"));
  assert.ok(identifiers.includes("SGR 1935+2154"));
  assert.ok(identifiers.includes("SWIFT J1913.1+1946"));
  assert.ok(!identifiers.some((id) => /4000|1280/i.test(id)));
});

test("academic-domain: matchScientificTags matches relevant high-energy tags", () => {
  const item1 = {
    title: "Plasma lensing and Faraday rotation of a repeating fast radio burst source",
    analysis: {
      problem: "Dispersion and scattering environment in FRB 20240114A",
      result: "Constrains electron column density",
      reason: "Direct probe of magnetar circum-burst plasma",
    },
  };
  const tags1 = matchScientificTags(item1);
  assert.ok(tags1.includes("FRB"));
  assert.ok(tags1.includes("MAG"));

  const item2 = {
    title:
      "Relativistic jet propagation in a collapsar wind: afterglow modeling of a long gamma-ray burst",
    analysis: {
      problem: "Jet deceleration and shock acceleration in GRB afterglows",
      result: "Lorentz factor Gamma > 100",
      reason: "Constraints on relativistic energy injection",
    },
  };
  const tags2 = matchScientificTags(item2);
  assert.ok(tags2.includes("GRB"));
});

test("academic-domain: deterministic skip rules catch off-domain papers", () => {
  assert.equal(DETERMINISTIC_SKIP_RULES.length, 4);
  const epRule = DETERMINISTIC_SKIP_RULES.find((r) => r.categoryPrefix === "astro-ph.EP");
  assert.ok(epRule);
  assert.ok(
    epRule.keywords.test("Transmission spectroscopy of hot Jupiters with transit observation")
  );
  assert.ok(!epRule.keywords.test("Supernova shock breakout in dense CSM"));

  assert.ok(ASTROPHYSICS_SYSTEM_PROMPT.includes("高能瞬变天体物理"));
});

test("academic-domain: formatAnnouncementInBeijing maps US announcement dates to Beijing Time correctly", () => {
  const sun = formatAnnouncementInBeijing("2026-10-04", "Sun");
  assert.equal(sun.beijingDate, "2026-10-05");
  assert.equal(sun.shortDate, "10-05");
  assert.equal(sun.chineseWeekday, "周一");
  assert.match(sun.batchKicker, /周一监测批次/u);

  const thu = formatAnnouncementInBeijing("2026-10-01", "Thu");
  assert.equal(thu.beijingDate, "2026-10-02");
  assert.equal(thu.shortDate, "10-02");
  assert.equal(thu.chineseWeekday, "周五");

  const wed = formatAnnouncementInBeijing("2026-09-30", "Wed");
  assert.equal(wed.beijingDate, "2026-10-01");
  assert.equal(wed.shortDate, "10-01");
  assert.equal(wed.chineseWeekday, "周四");

  const tue = formatAnnouncementInBeijing("2026-09-29", "Tue");
  assert.equal(tue.beijingDate, "2026-09-30");
  assert.equal(tue.chineseWeekday, "周三");

  const mon = formatAnnouncementInBeijing("2026-09-28", "Mon");
  assert.equal(mon.beijingDate, "2026-09-29");
  assert.equal(mon.chineseWeekday, "周二");
});

test("academic-domain: parseTransientEpoch accurately extracts discovery/eruption year or date", () => {
  assert.equal(parseTransientEpoch("GW170817"), "2017-08-17");
  assert.equal(parseTransientEpoch("GRB 250419A"), "2025-04-19");
  assert.equal(parseTransientEpoch("GRB 221009A"), "2022-10-09");
  assert.equal(parseTransientEpoch("SN 2024ggi"), "2024");
  assert.equal(parseTransientEpoch("AT 2018hyz"), "2018");
  assert.equal(parseTransientEpoch("FRB 20201124A"), "2020-11-24");
  assert.equal(parseTransientEpoch("UNKNOWN"), null);
});

test("academic-domain: normalizeStructuredClaim does not truncate on em-dash compound terms or leave unclosed parentheses", () => {
  const text =
    "强一级相变虽可在静态质量—半径关系中产生同引力质量、不同半径的孪生星，但这些解是否能由超新星产生的PNS沿守恒重子质量的冷却轨迹形成？尤其需要区分引力质量孪生与重子质量孪生，以及稳定强子解对混合分支可达性的限制。";
  const claim = normalizeStructuredClaim(text, "研究课题");

  assert.doesNotMatch(
    claim.headline,
    /静态质量$/u,
    "Headline must not be truncated right at em-dash in '静态质量—半径关系'"
  );
  assert.doesNotMatch(
    claim.headline,
    /[（(][^）)]*$/u,
    "Headline must not have unclosed opening parenthesis"
  );
  assert.notEqual(claim.headline, "强一级相变虽可在静态质量");
  assert.ok(claim.headline.length <= 35, "Headline should be within 35 characters");
  assert.equal(claim.detailed_text, text);
});

test("academic-domain: formatWeekIdZh and formatWeekIdEn format week identifiers naturally", () => {
  assert.equal(formatWeekIdZh("2026-W42"), "2026 年第 42 周 (2026-W42)");
  assert.equal(formatWeekIdZh("2026-W05"), "2026 年第 5 周 (2026-W05)");
  assert.equal(formatWeekIdZh("2026-W42", { withCode: false }), "2026 年第 42 周");
  assert.equal(formatWeekIdZh(""), "");
  assert.equal(formatWeekIdZh(null), "");

  assert.equal(formatWeekIdEn("2026-W42"), "Week 42, 2026");
  assert.equal(formatWeekIdEn("2026-W05"), "Week 5, 2026");
});

test("academic-domain: deriveFigurePhysicalCore extracts explicit core or derives in paper context", () => {
  // 1. Explicit physical core takes precedence
  const explicitEn = {
    label: "Fig. 1",
    caption: "Figure 1: Evolution of magnetic field lines.",
    physical_core:
      "Microphysical evolution mechanism of magnetic reconnection driving nonthermal electron injection.",
  };
  assert.equal(
    deriveFigurePhysicalCore(explicitEn),
    "Microphysical evolution mechanism of magnetic reconnection driving nonthermal electron injection."
  );

  const explicitZh = {
    label: "Fig. 1",
    caption: "Figure 1: Evolution of magnetic field lines.",
    physical_core: "展示黑洞吸积盘中磁重联驱动非热电子注入的微观物理演化机制。",
  };
  assert.equal(
    deriveFigurePhysicalCore(explicitZh, {}, { lang: "zh" }),
    "展示黑洞吸积盘中磁重联驱动非热电子注入的微观物理演化机制。"
  );

  // 2. Theoretical schematic
  const theoFigEn = {
    label: "Fig. 2",
    category: "theoretical",
    category_badge: "Physical Evolution",
    caption: "Figure 2: Schematic showing jet breakout through the stellar envelope.",
  };
  assert.equal(
    deriveFigurePhysicalCore(theoFigEn),
    "Core astrophysical driving mechanism, geometry, and theoretical evolution model."
  );

  const theoFigZh = {
    label: "Fig. 2",
    category: "theoretical",
    category_badge: "核心物理演化图",
    caption: "Figure 2: Schematic showing jet breakout through the stellar envelope.",
  };
  assert.equal(
    deriveFigurePhysicalCore(theoFigZh),
    "展示核心天体物理驱动机制、几何拓扑与理论演化模型架构。"
  );
  assert.equal(
    deriveFigurePhysicalCore(theoFigZh, {}, { lang: "en" }),
    "Core astrophysical driving mechanism, geometry, and theoretical evolution model."
  );

  // 3. Category priority: explicit category strictly overrides conflicting badge or caption keywords
  const conflictFig = {
    category: "theoretical",
    category_badge: "核心观测结果",
    caption: "Figure 2: Theoretical magnetic field parameter scan over model space.",
  };
  assert.equal(
    deriveFigurePhysicalCore(conflictFig, {}, { lang: "en" }),
    "Core astrophysical driving mechanism, geometry, and theoretical evolution model."
  );
  assert.equal(
    deriveFigurePhysicalCore(conflictFig),
    "展示核心天体物理驱动机制、几何拓扑与理论演化模型架构。"
  );

  const fitFig = {
    label: "Fig. 4",
    category: "fitting",
    category_badge: "数据拟合与模型对比",
    caption: "Figure 4: Observed light curve and best-fit analytic model with residuals.",
  };
  assert.equal(
    deriveFigurePhysicalCore(fitFig, {}, { lang: "en" }),
    "Comparison between theoretical models and observational data with posterior parameter constraints."
  );

  // 4. Grounded observational: sky localization map requires celestial/sky cues
  const skyMapFig = {
    category: "observational",
    caption: "Figure 1: Sky localization probability map with 90% credible region.",
  };
  assert.equal(
    deriveFigurePhysicalCore(skyMapFig),
    "Spatial celestial probability distribution and astrophysical localization."
  );

  // 5. Statistical probability distribution is NOT misclassified as a sky map
  const probDistFig = {
    category: "observational",
    caption: "Figure 6: Probability distribution of polarization degree across sample.",
  };
  assert.equal(
    deriveFigurePhysicalCore(probDistFig),
    "Statistical distribution and comparative population properties of the sample."
  );

  // 6. Timing power spectrum / QPO is distinguished from radiative SED
  const timingFig = {
    category: "observational",
    caption: "Figure 4: Power spectrum showing quasi-periodic oscillation (QPO) at 0.08 Hz.",
  };
  assert.equal(
    deriveFigurePhysicalCore(timingFig),
    "Power spectral density (PDS) and quasi-periodic oscillation (QPO) signatures."
  );

  // 7. Grounded observational: radiative energy spectrum (SED)
  const specFig = {
    category: "observational",
    caption: "Figure 5: Optical spectra and broadband spectral energy distribution.",
  };
  assert.equal(
    deriveFigurePhysicalCore(specFig),
    "Broadband spectral energy distribution (SED) and characteristic spectral structure."
  );

  // 8. Grounded observational: light curve
  const obsFig = {
    label: "Fig. 3",
    category: "observational",
    category_badge: "观测总体曲线/能谱",
    caption: "Figure 3: Multiband radio light curve showing temporal decay.",
  };
  assert.equal(
    deriveFigurePhysicalCore(obsFig, {}, { lang: "en" }),
    "Multi-wavelength photometric evolution and temporal light curves."
  );

  // 9. Empty or ungrounded figure returns empty string (fail-closed)
  assert.equal(deriveFigurePhysicalCore(null), "");
  assert.equal(deriveFigurePhysicalCore({}), "");
  assert.equal(deriveFigurePhysicalCore({ category: "unknown", caption: "random plot" }), "");
});

test("academic-domain: getBibliographicUrl and getBibliographicSourceName format external bibliographic links", async () => {
  const {
    getBibliographicUrl,
    getBibliographicSourceName,
    getDefaultBibliographicProvider,
    CANONICAL_BIBLIOGRAPHIC_PROVIDER,
    DEFAULT_BIBLIOGRAPHIC_PROVIDER,
  } = await import("../src/domain/academic-domain.mjs");

  assert.equal(CANONICAL_BIBLIOGRAPHIC_PROVIDER, "scix");
  assert.equal(DEFAULT_BIBLIOGRAPHIC_PROVIDER, "scix");

  // Explicit scix with forceMode=astrophysics
  assert.equal(
    getBibliographicUrl("2610.12345", { provider: "scix" }),
    "https://scixplorer.org/abs/arXiv:2610.12345?forceMode=astrophysics"
  );
  // Handles arXiv: prefix and versions
  assert.equal(
    getBibliographicUrl("arXiv:2610.12345v2", { provider: "scix" }),
    "https://scixplorer.org/abs/arXiv:2610.12345v2?forceMode=astrophysics"
  );
  // Custom forceMode
  assert.equal(
    getBibliographicUrl("2610.12345", { provider: "scix", forceMode: "planetary" }),
    "https://scixplorer.org/abs/arXiv:2610.12345?forceMode=planetary"
  );
  // Discipline context resolution (Issue #31)
  assert.equal(
    getBibliographicUrl("2610.12345", { provider: "scix", discipline: "astro-ph.EP" }),
    "https://scixplorer.org/abs/arXiv:2610.12345?forceMode=planetary"
  );
  assert.equal(
    getBibliographicUrl("2610.12345", {
      provider: "scix",
      discipline: { primary_category: "astro-ph.HE" },
    }),
    "https://scixplorer.org/abs/arXiv:2610.12345?forceMode=astrophysics"
  );
  // Disabled forceMode
  assert.equal(
    getBibliographicUrl("2610.12345", { provider: "scix", forceMode: null }),
    "https://scixplorer.org/abs/arXiv:2610.12345"
  );
  // Fallback / legacy ads provider
  assert.equal(
    getBibliographicUrl("2610.12345", { provider: "ads" }),
    "https://ui.adsabs.harvard.edu/abs/arXiv:2610.12345"
  );
  // Invalid inputs return empty string
  assert.equal(getBibliographicUrl(""), "");
  assert.equal(getBibliographicUrl(null), "");

  // Labels with explicit provider
  assert.equal(getBibliographicSourceName({ provider: "scix" }), "SciX (ADS)");
  assert.equal(getBibliographicSourceName({ provider: "scix", short: true }), "SciX");
  assert.equal(getBibliographicSourceName({ provider: "ads" }), "NASA ADS");
  assert.equal(getBibliographicSourceName({ provider: "ads", short: true }), "ADS");

  // Dynamic environment fallback verification with isolated cleanup
  const originalEnv = process.env.BIBLIOGRAPHIC_PROVIDER;
  try {
    delete process.env.BIBLIOGRAPHIC_PROVIDER;
    assert.equal(getDefaultBibliographicProvider(), "scix");
    assert.equal(
      getBibliographicUrl("2610.12345"),
      "https://scixplorer.org/abs/arXiv:2610.12345?forceMode=astrophysics"
    );
    assert.equal(getBibliographicSourceName(), "SciX (ADS)");

    process.env.BIBLIOGRAPHIC_PROVIDER = "ads";
    assert.equal(getDefaultBibliographicProvider(), "ads");
    assert.equal(
      getBibliographicUrl("2610.12345"),
      "https://ui.adsabs.harvard.edu/abs/arXiv:2610.12345"
    );
    assert.equal(getBibliographicSourceName(), "NASA ADS");

    process.env.BIBLIOGRAPHIC_PROVIDER = "scix";
    assert.equal(getDefaultBibliographicProvider(), "scix");
  } finally {
    if (originalEnv !== undefined) {
      process.env.BIBLIOGRAPHIC_PROVIDER = originalEnv;
    } else {
      delete process.env.BIBLIOGRAPHIC_PROVIDER;
    }
  }
});

test("academic-domain: groupPicksByTheme groups picks by thematic_highlights (theme_name, paper_ids) and English fallbacks", () => {
  const picks = [
    { arxiv_id: "2610.00001v1", title: "Paper 1" },
    { arxiv_id: "arXiv:2610.00002", title: "Paper 2" },
    { arxiv_id: "2610.00003", title: "Paper 3" },
  ];
  const weeklyData = {
    thematic_highlights: [
      {
        theme_name: "一、磁星与快速射电暴",
        summary: "本专题聚焦磁层辐射机制。",
        paper_ids: ["2610.00001", "2610.00002"],
      },
      {
        theme_name: "二、空置专题（无对应必读）",
        summary: "不应出现在分组结果中。",
        paper_ids: ["2610.99999"],
      },
    ],
  };

  const groups = groupPicksByTheme(picks, weeklyData);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].theme, "一、磁星与快速射电暴");
  assert.equal(groups[0].description, "本专题聚焦磁层辐射机制。");
  assert.deepEqual(
    groups[0].picks.map((p) => p.arxiv_id),
    ["2610.00001v1", "arXiv:2610.00002"]
  );
  assert.equal(groups[1].theme, "Cross-Disciplinary & Extended Highlights");
  assert.deepEqual(
    groups[1].picks.map((p) => p.arxiv_id),
    ["2610.00003"]
  );

  // Fallback when no thematic_highlights exist
  const fallbackGroups = groupPicksByTheme(picks, {});
  assert.equal(fallbackGroups.length, 1);
  assert.equal(fallbackGroups[0].theme, "General Highlights");
  assert.equal(fallbackGroups[0].picks.length, 3);
});

test("academic-domain: formatSystemTime formats system timestamps to Beijing Time (UTC+8)", () => {
  // Exact UTC timestamp: 2026-11-02 12:00:00 UTC -> 2026-11-02 20:00:00 UTC+8
  const formatted = formatSystemTime("2026-11-02T12:00:00Z");
  assert.match(formatted, /2026-11-02 20:00/u);
  assert.match(formatted, /UTC\+8/u);

  // Date only option
  const dateOnly = formatSystemTime("2026-11-02T18:00:00Z", { dateOnly: true });
  assert.equal(dateOnly, "2026-11-03"); // crossed midnight in UTC+8

  // Edge cases & invalid inputs
  assert.equal(formatSystemTime(null), "");
  assert.equal(formatSystemTime(""), "");
  assert.equal(formatSystemTime("invalid-date"), "invalid-date");
});

test("academic-domain: formatScientificEpoch strictly preserves native scientific temporal frames without time-zone shifting", () => {
  // ISO UTC string should stay UTC, not shifted to UTC+8
  const utcEpoch = formatScientificEpoch("2026-09-10T12:00:00Z");
  assert.match(utcEpoch, /2026-09-10 12:00:00/u);
  assert.match(utcEpoch, /UTC/u);
  assert.doesNotMatch(utcEpoch, /20:00/u); // must NOT shift to 20:00 UTC+8!

  // MJD input
  const mjdEpoch = formatScientificEpoch({ mjd: 59832.54167 });
  assert.equal(mjdEpoch, "MJD 59832.54167");

  // Relative time from trigger T0
  const relativeEpoch = formatScientificEpoch({ relativeSeconds: 124.5, reference: "T0" });
  assert.equal(relativeEpoch, "+124.5 s post-T0");

  // Labeled custom epoch object
  const labeledEpoch = formatScientificEpoch({
    utc: "2026-10-09T13:16:59.99Z",
    mjd: 60226.55347,
    label: "GRB 261009A Trigger T0",
  });
  assert.match(labeledEpoch, /GRB 261009A Trigger T0/u);
  assert.match(labeledEpoch, /13:16:59\.99 UTC/u);
  assert.match(labeledEpoch, /MJD 60226\.55347/u);

  // Graceful fallback for empty/null
  assert.equal(formatScientificEpoch(null), "");
  assert.equal(formatScientificEpoch(""), "");
});

test("academic-domain: formatWorkBibTeX generates valid standard BibTeX for journal and arXiv versions", () => {
  // Journal version (e.g. Arnett 1982)
  const journalVersion = {
    title: "Type I Supernovae. I. An Analytic Solution for the Light Curve",
    authors: [{ display_name: "W. D. Arnett" }],
    release_date: { value: "1982-10-01" },
    journal: {
      name: "Astrophysical Journal",
      volume: "253",
      first_page: "785",
    },
    doi: "10.1086/159681",
  };
  const bib1 = formatWorkBibTeX({}, journalVersion);
  assert.match(bib1, /@article\{arnett1982,/u);
  assert.match(
    bib1,
    /title = \{Type I Supernovae\. I\. An Analytic Solution for the Light Curve\}/u
  );
  assert.match(bib1, /author = \{W\. D\. Arnett\}/u);
  assert.match(bib1, /journal = \{Astrophysical Journal\}/u);
  assert.match(bib1, /volume = \{253\}/u);
  assert.match(bib1, /pages = \{785\}/u);
  assert.match(bib1, /doi = \{10\.1086\/159681\}/u);

  // arXiv version (e.g. recent preprint)
  const arxivVersion = {
    title: "Fast Radio Burst Polarimetry and Magnetar Outflows",
    authors: [{ display_name: "Wei-Cheng Long" }, { display_name: "Yun-Wei Yu" }],
    release_date: { value: "2026-03-15" },
    arxiv_id: "2603.01234",
  };
  const bib2 = formatWorkBibTeX({}, arxivVersion);
  assert.match(bib2, /@article\{long2026,/u);
  assert.match(bib2, /author = \{Wei-Cheng Long and Yun-Wei Yu\}/u);
  assert.match(bib2, /eprint = \{2603\.01234\}/u);
  assert.match(bib2, /archivePrefix = \{arXiv\}/u);

  // Fallback for null
  assert.equal(formatWorkBibTeX({}, null), "");
});

test("academic-domain: formatAuthorList handles strings, author objects, max limits, and legacy mode", () => {
  // Empty or invalid
  assert.equal(formatAuthorList(null), "Not recorded");
  assert.equal(formatAuthorList([]), "Not recorded");

  // String array
  assert.equal(formatAuthorList(["Author A", "Author B"]), "Author A, Author B");
  assert.equal(formatAuthorList(["A", "B", "C", "D"], { max: 3 }), "A, B, C et al.");
  assert.equal(formatAuthorList(["A", "B", "C", "D"], { max: 3, isLegacy: true }), "A, B, C 等");

  // Object array (OpenAlex / work reader schema)
  const objAuthors = [
    { display_name: "Wei-Cheng Long" },
    { display_name: "Yun-Wei Yu" },
    { display_name: "Zheng-Xiang Li" },
    { display_name: "Zhi-Qiang Shen" },
  ];
  assert.equal(formatAuthorList(objAuthors, { max: 2 }), "Wei-Cheng Long, Yun-Wei Yu et al.");
  assert.equal(
    formatAuthorList(objAuthors, { max: 5 }),
    "Wei-Cheng Long, Yun-Wei Yu, Zheng-Xiang Li, Zhi-Qiang Shen"
  );
});

test("academic-domain: SSOT scope, two hard gates, research-utility grading, Follow/Skip definitions, and reference-only causal chain", () => {
  assert.equal(OWN_DIRECTION_TOPICS.length, 4);
  assert.ok(OWN_DIRECTION_SCOPE_TEXT.includes("宇宙线的加速、传播与成分"));
  assert.ok(OWN_DIRECTION_SCOPE_TEXT.includes("高能中微子源"));
  assert.ok(OWN_DIRECTION_SCOPE_TEXT.includes("天体物理辐射机制"));
  assert.ok(OWN_DIRECTION_SCOPE_TEXT.includes("多信使对应体"));

  // Core domain preserves HE transients and explicitly adds 本方向
  assert.ok(CORE_DOMAIN_SCOPE_TEXT.includes("FRB/PRS"));
  assert.ok(CORE_DOMAIN_SCOPE_TEXT.includes("超新星中心引擎"));
  assert.ok(CORE_DOMAIN_SCOPE_TEXT.includes("宇宙线的加速、传播与成分"));
  assert.ok(CORE_DOMAIN_SCOPE_TEXT.includes("高能中微子源"));
  assert.ok(CORE_DOMAIN_SCOPE_TEXT.includes("天体物理辐射机制"));
  assert.ok(CORE_DOMAIN_SCOPE_TEXT.includes("多信使对应体"));

  // Five items remain only as informal utility examples (not a hard OR checklist)
  assert.equal(MUST_READ_CRITERIA.length, 5);
  for (const item of MUST_READ_CRITERIA) assert.ok(MUST_READ_CRITERIA_TEXT.includes(item));
  assert.match(MUST_READ_CRITERIA_TEXT, /非正式示例/u);
  assert.match(MUST_READ_CRITERIA_TEXT, /不是必须命中的清单/u);
  assert.match(MUST_READ_CRITERIA_TEXT, /不得作为硬性 OR 门槛/u);

  // Two hard gates: core field + body evidence (never from the abstract alone)
  assert.match(MUST_READ_CRITERIA_TEXT, /两道硬门槛/u);
  assert.match(MUST_READ_CRITERIA_TEXT, /核心研究方向/u);
  assert.match(MUST_READ_CRITERIA_TEXT, /正文文本证据门槛/u);
  assert.match(MUST_READ_CRITERIA_TEXT, /不得只依据摘要定为 must_read/u);
  assert.match(MUST_READ_CRITERIA_TEXT, /must_read_candidate/u);

  // After both gates: research utility, not "breakthrough" as the only standard
  assert.match(MUST_READ_CRITERIA_TEXT, /研究效用/u);
  assert.ok(MUST_READ_CRITERIA_TEXT.includes("不以“是否突破”作为唯一标准"));
  assert.match(
    MUST_READ_CRITERIA_TEXT,
    /增量观测、理论限制、方法改进和能检验研究假设的结果都可能有用/u
  );

  // No five-OR hard bar, no privileged causal gate
  for (const text of [
    MUST_READ_CRITERIA_TEXT,
    PRIORITY_DEFINITIONS_TEXT,
    ASTROPHYSICS_SYSTEM_PROMPT,
  ]) {
    assert.doesNotMatch(text, /满足(?:以下)?(?:五条)?.{0,6}其一/u);
    assert.doesNotMatch(text, /OR 关系|五条并列|五条 OR/u);
    assert.doesNotMatch(text, /先过因果链/u);
    assert.doesNotMatch(text, /优先评为\s*must_read/u);
  }
  assert.match(MUST_READ_CRITERIA_TEXT, /因果链条仅作加分或参考/u);
  assert.match(MUST_READ_CRITERIA_TEXT, /不是前置门槛/u);
  assert.match(MUST_READ_CRITERIA_TEXT, /背景引用.*不/u);

  // Follow and Skip canonical definitions (restored utility split, not "不够决定性的增量")
  assert.ok(PRIORITY_DEFINITIONS_TEXT.includes("按研究效用值得作为 Must Read"));
  assert.match(PRIORITY_DEFINITIONS_TEXT, /worth_knowing（Follow）：属于领域内、值得了解/u);
  assert.match(PRIORITY_DEFINITIONS_TEXT, /尚未同时满足两道硬门槛与研究效用标准/u);
  assert.ok(PRIORITY_DEFINITIONS_TEXT.includes("与高能瞬变及本方向无实质联系"));
  for (const text of [
    MUST_READ_CRITERIA_TEXT,
    PRIORITY_DEFINITIONS_TEXT,
    ASTROPHYSICS_SYSTEM_PROMPT,
  ]) {
    assert.doesNotMatch(text, /不够决定性的增量工作/u);
  }

  // ASTROPHYSICS_SYSTEM_PROMPT integrates the SSOT
  assert.ok(ASTROPHYSICS_SYSTEM_PROMPT.includes(OWN_DIRECTION_SCOPE_TEXT));
  assert.ok(ASTROPHYSICS_SYSTEM_PROMPT.includes("不以“是否突破”作为唯一标准"));
  assert.ok(ASTROPHYSICS_SYSTEM_PROMPT.includes("与高能瞬变及本方向无实质联系"));

  // Causal context guidance is reference-only: no five-OR wording, no privileged upgrade
  const guidance = formatCausalContextGuidance("- stage:demo", { includeAnchorContract: true });
  assert.ok(guidance.includes("- stage:demo"));
  assert.doesNotMatch(guidance, /优先评为\s*must_read/u);
  assert.doesNotMatch(guidance, /五条|OR 条件|并列/u);
  assert.match(guidance, /仅作加分或参考/u);
  assert.match(guidance, /不是前置门槛/u);
  assert.match(guidance, /背景引用.*不构成升格理由/u);
  assert.ok(guidance.includes("causal_anchor"));
});

test("academic-domain: abstract-stage rule forbids finalizing must_read from an abstract", () => {
  assert.match(ABSTRACT_STAGE_PRIORITY_RULE_TEXT, /摘要/u);
  assert.match(ABSTRACT_STAGE_PRIORITY_RULE_TEXT, /不得.*must_read/u);
  assert.match(ABSTRACT_STAGE_PRIORITY_RULE_TEXT, /worth_knowing/u);
  assert.match(ABSTRACT_STAGE_PRIORITY_RULE_TEXT, /must_read_candidate/u);
});

test("academic-domain: classifyOwnDirection identifies 2611.33319 and 2611.33324 fixtures and rejects non-own-direction / skip papers", () => {
  const snCounterpart261133319 = {
    arxiv_id: "2611.33319",
    title:
      "A Tale of Two Type IIb Supernovae: Radio-loud and Radio-silent Candidate Counterparts to Sub-solar Mass Gravitational-wave Triggers",
    categories: ["astro-ph.HE"],
    abstract:
      "On 2025 November 12, the LIGO-Virgo-KAGRA collaboration reported S251112cm, a gravitational-wave (GW) candidate from a compact binary merger with at least one sub-solar-mass component. Optical follow-up identified SN 2025adtq, a Type IIb supernova (SN) within the localization volume. We present deep VLA radio observations at 6-10 GHz: SN 2025adtq remains undetected to 3sigma limits of ~7.8 uJy, excluding jet models that remained viable for SN 2025ulz and constraining relativistic jet afterglows and CSM interaction.",
    priority: "worth_knowing",
  };
  assert.equal(classifyOwnDirection(snCounterpart261133319), true);

  // Also test title+abstract without explicit CSM/afterglow keywords (closer to raw abstract)
  const snCounterpartAbstractOnly = {
    arxiv_id: "2611.33319",
    title:
      "A Tale of Two Type IIb Supernovae: Radio-loud and Radio-silent Candidate Counterparts to Sub-solar Mass Gravitational-wave Triggers",
    categories: ["astro-ph.HE"],
    abstract:
      "We present deep Karl G. Jansky Very Large Array observations of SN 2025adtq at 6-10 GHz. Whereas SN 2025ulz has a significant 6-10 GHz counterpart, SN 2025adtq remains undetected to 3sigma limits of ~7.8 uJy, implying a radio luminosity density one order of magnitude below SN 2025ulz, excluding jet models that remained viable for SN 2025ulz. This calls for multi-wavelength follow up observations of candidate sub-solar GW events.",
  };
  assert.equal(classifyOwnDirection(snCounterpartAbstractOnly), true);

  const nuSrcAgent261133324 = {
    arxiv_id: "2611.33324",
    title: "NuSrcAgent: An AI Agent for High-Energy Neutrino Source Searches",
    categories: ["astro-ph.HE", "hep-ex", "hep-ph"],
    abstract:
      "Identifying the sources of high-energy cosmic neutrinos is crucial for understanding cosmic particle accelerators. We present NuSrcAgent, an AI agent for high-energy neutrino source searches on public IceCube data, supporting single-source and catalog stacking analyses.",
    priority: "worth_knowing",
  };
  assert.equal(classifyOwnDirection(nuSrcAgent261133324), true);

  // Cosmic ray acceleration & propagation
  assert.equal(
    classifyOwnDirection({
      title: "Diffusive shock acceleration and propagation of ultra-high-energy cosmic rays",
      categories: ["astro-ph.HE"],
      abstract:
        "We model cosmic-ray acceleration at supernova remnant shocks and cosmic ray composition near the knee.",
    }),
    true
  );

  // Radiation mechanism (jet/shock/CSM)
  assert.equal(
    classifyOwnDirection({
      title: "Pitch-angle anisotropy in synchrotron cooling of magnetized relativistic jets",
      categories: ["astro-ph.HE"],
      abstract:
        "We derive non-thermal synchrotron and inverse Compton radiation spectra in relativistic shocks.",
    }),
    true
  );

  // Negative 1: generic FRB-only paper without jet/shock/CSM radiation mechanism, CR, HE neutrino, or MM counterpart
  assert.equal(
    classifyOwnDirection({
      title: "Dispersion measure and Faraday rotation of repeating FRB 20240114A",
      categories: ["astro-ph.HE"],
      abstract:
        "We report 200 bursts from repeating FRB 20240114A with FAST, measuring its dispersion measure variations, rotation measure, and host galaxy stellar mass.",
      priority: "worth_knowing",
    }),
    false
  );

  // Negative 2: unrelated HE topic (PTA timing / NS EOS)
  assert.equal(
    classifyOwnDirection({
      title: "Pulsar timing array observing strategy for nanohertz gravitational wave background",
      categories: ["astro-ph.HE"],
      abstract:
        "We optimize pulsar observing cadence to improve sensitivity to the stochastic gravitational-wave background.",
    }),
    false
  );

  // Negative 3: off-domain paper (2611.33326 / exoplanet)
  assert.equal(
    classifyOwnDirection({
      arxiv_id: "2611.33326",
      title:
        "Beyond the blur: Radial binning trumps stellar migration in resolved star formation histories",
      categories: ["astro-ph.GA"],
      abstract: "We assess specific star formation rates in Milky-Way-mass galaxy simulations.",
    }),
    false
  );
  assert.equal(
    classifyOwnDirection({
      title: "Transmission spectroscopy of hot Jupiter WASP-121b",
      categories: ["astro-ph.EP"],
      abstract: "We detect water vapor in a planetary atmosphere.",
    }),
    false
  );

  // Negative 4: skip papers must never be tagged 本方向
  assert.equal(
    classifyOwnDirection({
      title: "Jet models and neutrino sources in an off-domain context",
      categories: ["astro-ph.HE"],
      abstract: "High-energy neutrino sources and relativistic jet afterglows.",
      priority: "skip",
    }),
    false
  );

  // Negative 5: stellar/dust radiative transfer & MeV thermal core-collapse neutrino flux must NOT be tagged 本方向
  assert.equal(
    classifyOwnDirection({
      title: "Three-dimensional radiative transfer of dust emission in star-forming galaxies",
      categories: ["astro-ph.GA"],
      abstract:
        "We solve dust radiative transfer to model the infrared emission spectrum of galaxies.",
    }),
    false
  );
  assert.equal(
    classifyOwnDirection({
      title: "MeV neutrino flux and proto-neutron star cooling in core-collapse supernovae",
      categories: ["astro-ph.HE"],
      abstract:
        "We compute thermal MeV neutrino emission and flavor oscillations during proto-neutron star cooling.",
    }),
    false
  );
});

test("academic-domain: NON_GOAL_RULES and evaluateScreeningPolicy reject LIV/BSM probes while preserving core and FRB positives", () => {
  assert.ok(PRIMARY_QUESTION_KINDS.includes("astrophysical_core"));
  assert.ok(PRIMARY_QUESTION_KINDS.includes("non_goal_bsm_probe"));
  assert.ok(NON_GOAL_RULES.length >= 1);
  assert.ok(NON_GOALS_TEXT.includes("non_goal_bsm_probe"));
  assert.ok(formatDomainCriteriaBlock().includes(NON_GOALS_TEXT));
  assert.ok(ASTROPHYSICS_SYSTEM_PROMPT.includes(NON_GOALS_TEXT));

  const driftedLivSamples = [
    {
      arxiv_id: "2612.38453",
      title:
        "Profile Likelihood Analysis of Lorentz Invariance Violation with the Carpet-3 300 TeV Photon for GRB 221009A",
      categories: ["astro-ph.HE"],
      abstract:
        "A recent Bayesian inference-based analysis showed that a candidate 300 TeV photon from GRB 221009A is consistent with subluminal linear Lorentz invariance violation (LIV).",
    },
    {
      arxiv_id: "2612.39005",
      title: "High-Energy Astrophysical Tests of Lorentz Symmetry",
      categories: ["astro-ph.HE", "gr-qc", "hep-ph"],
      abstract:
        "High-energy cosmic messengers such as gamma rays, neutrinos, and cosmic rays offer avenues for testing quantum gravity and Lorentz invariance.",
    },
    {
      arxiv_id: "2612.13063",
      title:
        "Lorentz invariance violation search with flaring active galactic nuclei observations of the first Large-Sized Telescope of CTAO",
      categories: ["astro-ph.HE"],
      abstract:
        "We search for Lorentz invariance violation using VHE gamma-ray observations of flaring AGN.",
    },
    {
      arxiv_id: "synthetic-alp",
      title: "Constraining photon-ALP mixing with GRB 221009A TeV spectra",
      categories: ["astro-ph.HE"],
      abstract: "We constrain axion-like particles using LHAASO observations of GRB 221009A.",
    },
  ];

  for (const sample of driftedLivSamples) {
    const nonGoal = classifyNonGoal(sample);
    assert.equal(nonGoal?.kind, "non_goal_bsm_probe", sample.arxiv_id);
    assert.equal(classifyOwnDirection(sample), false, sample.arxiv_id);

    // Even if an LLM mistakenly tries to promote it to must_read + own_direction: true
    const bodyDecision = evaluateScreeningPolicy(
      { priority: "must_read", own_direction: true, primary_question_kind: "astrophysical_core" },
      { entry: sample, stage: "body", bodyGatePassed: true }
    );
    assert.equal(bodyDecision.priority, "skip", sample.arxiv_id);
    assert.equal(bodyDecision.own_direction, false, sample.arxiv_id);
    assert.equal(bodyDecision.primary_question_kind, "non_goal_bsm_probe", sample.arxiv_id);
  }

  // Positive: source-physics paper mentioning LIV only in passing in abstract must not be skipped
  const passingMention = {
    title: "Multi-wavelength afterglow modeling and internal shock lags in GRB 221009A",
    categories: ["astro-ph.HE"],
    abstract:
      "We model synchrotron and SSC radiation in the relativistic jet afterglow and briefly compare intrinsic lags against Lorentz invariance violation bounds.",
  };
  assert.equal(classifyNonGoal(passingMention), null);
  assert.equal(classifyOwnDirection(passingMention), true);
  assert.deepEqual(
    evaluateScreeningPolicy(
      { priority: "must_read", own_direction: true, primary_question_kind: "astrophysical_core" },
      { entry: passingMention, stage: "body", bodyGatePassed: true }
    ),
    {
      priority: "must_read",
      own_direction: true,
      primary_question_kind: "astrophysical_core",
      must_read_candidate: false,
      non_goal_rule_id: null,
    }
  );

  // Decision 1:A: generic HE transient core paper (own_direction: false) remains eligible for must_read
  const genericFrb = {
    title: "Dispersion measure and Faraday rotation of repeating FRB 20240114A",
    categories: ["astro-ph.HE"],
    abstract:
      "We report 200 bursts from repeating FRB 20240114A with FAST, measuring its dispersion measure variations and rotation measure.",
  };
  assert.deepEqual(
    evaluateScreeningPolicy(
      { priority: "must_read", own_direction: false, primary_question_kind: "astrophysical_core" },
      { entry: genericFrb, stage: "body", bodyGatePassed: true }
    ),
    {
      priority: "must_read",
      own_direction: false,
      primary_question_kind: "astrophysical_core",
      must_read_candidate: false,
      non_goal_rule_id: null,
    }
  );

  // Abstract stage caps must_read to worth_knowing with must_read_candidate: true
  assert.deepEqual(
    evaluateScreeningPolicy(
      { priority: "must_read", own_direction: true, primary_question_kind: "astrophysical_core" },
      { entry: passingMention, stage: "abstract" }
    ),
    {
      priority: "worth_knowing",
      own_direction: true,
      primary_question_kind: "astrophysical_core",
      must_read_candidate: true,
      non_goal_rule_id: null,
    }
  );

  // peripheral_he caps must_read to worth_knowing and forces own_direction: false
  assert.deepEqual(
    evaluateScreeningPolicy(
      { priority: "must_read", own_direction: true, primary_question_kind: "peripheral_he" },
      {
        entry: {
          title: "Pulsar timing array observing strategy",
          categories: ["astro-ph.HE"],
          abstract: "We optimize pulsar timing cadence.",
        },
        stage: "body",
        bodyGatePassed: true,
      }
    ),
    {
      priority: "worth_knowing",
      own_direction: false,
      primary_question_kind: "peripheral_he",
      must_read_candidate: false,
      non_goal_rule_id: null,
    }
  );
});
