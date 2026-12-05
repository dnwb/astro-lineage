import test from "node:test";
import assert from "node:assert/strict";
import { deterministicTriageFilter } from "../scripts/arxiv-triage-filter.mjs";
import {
  buildTriagePrompt,
  buildBatchTriagePrompt,
  normalizeTriageOutput,
  triagePaper,
  triageBatch,
  safeParseTriageJson,
} from "../scripts/arxiv-triage.mjs";

test("deterministicTriageFilter filters obvious off-domain papers without HE category", () => {
  const exoplanetEntry = {
    arxiv_id: "2609.11111",
    revision: 1,
    title: "Atmospheric transmission spectra of hot Jupiter WASP-121b",
    categories: ["astro-ph.EP"],
    abstract: "We observe the transmission spectra of WASP-121b and detect water vapor absorption.",
  };

  const solarEntry = {
    arxiv_id: "2609.22222",
    revision: 1,
    title: "Helioseismology constraints on solar corona heating",
    categories: ["astro-ph.SR"],
    abstract: "We use SDO data to analyze solar corona oscillations and wave dissipation.",
  };

  const cosmologyEntry = {
    arxiv_id: "2609.33333",
    revision: 1,
    title: "Baryon acoustic oscillations from dark energy survey year 6",
    categories: ["astro-ph.CO"],
    abstract: "We measure the BAO peak scale using galaxy clustering data.",
  };

  const filteredExoplanet = deterministicTriageFilter(exoplanetEntry);
  assert.ok(filteredExoplanet);
  assert.equal(filteredExoplanet.priority, "skip");
  assert.equal(filteredExoplanet.filter_source, "deterministic_rule");
  assert.ok(filteredExoplanet.evidence[0].quote.length >= 15);
  assert.ok(exoplanetEntry.abstract.includes(filteredExoplanet.evidence[0].quote));

  const filteredSolar = deterministicTriageFilter(solarEntry);
  assert.ok(filteredSolar);
  assert.equal(filteredSolar.priority, "skip");

  const filteredCosmo = deterministicTriageFilter(cosmologyEntry);
  assert.ok(filteredCosmo);
  assert.equal(filteredCosmo.priority, "skip");
});

test("deterministicTriageFilter never filters papers with astro-ph.HE", () => {
  const transientEntry = {
    arxiv_id: "2609.44444",
    revision: 1,
    title: "Exoplanet-like periodic modulation in a magnetar candidate",
    categories: ["astro-ph.HE", "astro-ph.EP"],
    abstract: "We report periodic timing variations in a newly discovered magnetar.",
  };

  assert.equal(deterministicTriageFilter(transientEntry), null);
});

test("buildTriagePrompt builds asymmetric prompt with metadata and criteria", () => {
  const entry = {
    arxiv_id: "2609.55555",
    revision: 2,
    title: "Shock Breakout in Type II Supernovae",
    authors: ["Jane Doe", "John Smith"],
    primary_category: "astro-ph.HE",
    categories: ["astro-ph.HE", "astro-ph.SR"],
    abstract: "We simulate relativistic shock breakout through a dense circumstellar medium.",
  };

  const prompt = buildTriagePrompt(entry);
  assert.ok(prompt.includes("2609.55555"));
  assert.ok(prompt.includes("Shock Breakout"));
  assert.ok(prompt.includes("非对称返回规范"));
  assert.ok(prompt.includes("must_read"));
  assert.ok(prompt.includes("skip"));
});

test("normalizeTriageOutput populates defaults for compact skip responses", () => {
  const entry = {
    arxiv_id: "2609.66666",
    revision: 1,
    abstract: "A study of globular cluster chemical abundance.",
  };

  const rawSkip = {
    priority: "skip",
    reason: "球状星团化学丰度研究，与高能瞬变天体物理无实质联系。",
    evidence: [
      {
        section: "Abstract",
        quote: "A study of globular cluster chemical abundance.",
        supports: ["reason"],
      },
    ],
  };

  const normalized = normalizeTriageOutput(rawSkip, entry);
  assert.equal(normalized.priority, "skip");
  assert.equal(normalized.result, "unknown");
  assert.equal(normalized.problem, "unknown");
  assert.equal(normalized.method, "unknown");
  assert.deepEqual(normalized.assumptions, []);
  assert.deepEqual(normalized.limits, []);
  assert.deepEqual(normalized.inspected_sections, ["Abstract"]);
  assert.ok(normalized.evidence[0].supports.includes("reason"));
  assert.ok(normalized.evidence[0].supports.includes("result"));
});

test("triagePaper routes via deterministic filter or LLM call", async () => {
  const offDomain = {
    arxiv_id: "2609.77777",
    revision: 1,
    title: "Exoplanets atmospheric survey",
    categories: ["astro-ph.EP"],
    abstract: "Survey of exoplanets in the nearby solar neighborhood.",
  };

  let modelCalled = false;
  const decision1 = await triagePaper(offDomain, {
    modelCall: async () => {
      modelCalled = true;
      return "{}";
    },
  });

  assert.equal(decision1.priority, "skip");
  assert.equal(decision1.filter_source, "deterministic_rule");
  assert.equal(modelCalled, false);

  const coreDomain = {
    arxiv_id: "2609.88888",
    revision: 1,
    title: "Fast Radio Burst repeating source localized to a magnetar",
    categories: ["astro-ph.HE"],
    abstract: "We localize a new repeating FRB to an active magnetar.",
  };

  const decision2 = await triagePaper(coreDomain, {
    modelCall: async ({ stage, prompt }) => {
      assert.equal(stage, "abstract");
      assert.ok(prompt.includes("Fast Radio Burst"));
      return JSON.stringify({ priority: "must_read", reason: "FRB 关键发现" });
    },
  });

  assert.ok(decision2.includes("must_read"));
});

test("deterministicTriageFilter filters pure instrumentation papers without HE category", () => {
  const imEntry = {
    arxiv_id: "2609.99901",
    revision: 1,
    title: "Wavefront sensing and pointing accuracy calibration for adaptive optics",
    categories: ["astro-ph.IM"],
    abstract:
      "We evaluate the wavefront sensor pointing accuracy under dynamic atmospheric turbulence.",
  };

  const filtered = deterministicTriageFilter(imEntry);
  assert.ok(filtered);
  assert.equal(filtered.priority, "skip");
  assert.equal(filtered.filter_source, "deterministic_rule");
});

test("buildBatchTriagePrompt formats multi-paper indexed prompt with JSON array contract", () => {
  const entries = [
    {
      arxiv_id: "2609.00001",
      revision: 1,
      title: "Paper One",
      categories: ["astro-ph.HE"],
      abstract: "Abstract 1",
    },
    {
      arxiv_id: "2609.00002",
      revision: 1,
      title: "Paper Two",
      categories: ["astro-ph.HE"],
      abstract: "Abstract 2",
    },
  ];

  const prompt = buildBatchTriagePrompt(entries);
  assert.ok(prompt.includes("--- 论文 [1/2] ---"));
  assert.ok(prompt.includes("--- 论文 [2/2] ---"));
  assert.ok(prompt.includes("2609.00001"));
  assert.ok(prompt.includes("2609.00002"));
  assert.ok(prompt.includes("合法的 JSON 数组"));
});

test("triageBatch processes mixed entries with deterministic shortcuts and micro-batched model calls", async () => {
  const entries = [
    {
      arxiv_id: "2609.00011",
      revision: 1,
      title: "Atmospheric transmission of exoplanets",
      categories: ["astro-ph.EP"],
      abstract: "Transmission spectra analysis of a warm Neptune exoplanet atmosphere.",
    },
    {
      arxiv_id: "2609.00012",
      revision: 1,
      title: "Repeating Fast Radio Burst from a magnetar wind nebula",
      categories: ["astro-ph.HE"],
      abstract:
        "We report radio observations of a repeating Fast Radio Burst embedded in a magnetar nebula.",
    },
    {
      arxiv_id: "2609.00013",
      revision: 1,
      title: "Supernova Shock Breakout in dense circumstellar matter",
      categories: ["astro-ph.HE"],
      abstract: "Numerical simulations of shock breakout radiation in dense circumstellar matter.",
    },
  ];

  let batchModelCallCount = 0;
  const results = await triageBatch(entries, {
    batchSize: 2,
    concurrency: 2,
    modelCall: async ({ stage, prompt: _prompt }) => {
      assert.equal(stage, "abstract");
      batchModelCallCount++;
      return JSON.stringify([
        {
          arxiv_id: "2609.00012",
          priority: "must_read",
          reason: "FRB 磁星风云宿主环境重要突破",
          quote:
            "We report radio observations of a repeating Fast Radio Burst embedded in a magnetar nebula.",
        },
        {
          arxiv_id: "2609.00013",
          priority: "worth_knowing",
          must_read_candidate: true,
          reason: "激波破越数值模拟重要工作",
          quote: "Numerical simulations of shock breakout radiation in dense circumstellar matter.",
        },
      ]);
    },
  });

  // Paper 1 was filtered deterministically without calling LLM
  assert.equal(batchModelCallCount, 1);
  assert.equal(results.size, 3);

  const res1 = results.get("2609.00011");
  assert.equal(res1.priority, "skip");
  assert.equal(res1.filter_source, "deterministic_rule");

  const res2 = results.get("2609.00012");
  // Abstract-only triage cannot finalize Must Read: capped to Follow + explicit candidate flag
  assert.equal(res2.priority, "worth_knowing");
  assert.equal(res2.must_read_candidate, true);
  assert.ok(res2.reason.includes("FRB"));
  assert.equal(
    res2.evidence[0].quote,
    "We report radio observations of a repeating Fast Radio Burst embedded in a magnetar nebula."
  );

  const res3 = results.get("2609.00013");
  assert.equal(res3.priority, "worth_knowing");
  assert.equal(res3.must_read_candidate, true);
  assert.ok(res3.reason.includes("激波破越"));
});

test("safeParseTriageJson parses JSON with unescaped TeX commands without throwing Bad escaped character", () => {
  // Simulates model responses containing raw TeX math escapes
  const rawWithSingleEscapes =
    '{\n  "priority": "skip",\n  "reason": "研究中微子通量 $\\nu$ 与激波角 $\\theta_j$ 及标度律 $\\alpha$",\n  "quote": "neutrino flux and shock angle"\n}';
  const parsed = safeParseTriageJson(rawWithSingleEscapes);
  assert.equal(parsed.priority, "skip");
  assert.ok(parsed.reason.includes("中微子通量"));

  const rawWithDoubleEscapes =
    '{\n  "priority": "skip",\n  "reason": "衰变至 \\\\alpha 粒子与 \\\\gamma 射线",\n  "quote": "alpha particles"\n}';
  const parsed2 = safeParseTriageJson(rawWithDoubleEscapes);
  assert.equal(parsed2.priority, "skip");
  assert.ok(parsed2.reason.includes("粒子"));
});

test("buildTriagePrompt and buildBatchTriagePrompt use SSOT utility grading, 本方向 scope, abstract-stage cap, and reference-only causal wording", () => {
  const entry = {
    arxiv_id: "2611.33324",
    revision: 1,
    title: "NuSrcAgent: An AI Agent for High-Energy Neutrino Source Searches",
    authors: ["Bei Zhou", "Po-Wen Chang", "Kohta Murase"],
    primary_category: "astro-ph.HE",
    categories: ["astro-ph.HE", "hep-ex", "hep-ph"],
    abstract:
      "We present an AI agent for high-energy neutrino source searches on public IceCube data.",
  };

  const singlePrompt = buildTriagePrompt(entry, { causalContext: "- stage:demo: example stage" });
  for (const prompt of [
    singlePrompt,
    buildBatchTriagePrompt([entry], { causalContextFor: () => "- stage:demo: example stage" }),
  ]) {
    assert.ok(prompt.includes("宇宙线的加速、传播与成分"));
    assert.ok(prompt.includes("高能中微子源"));
    assert.ok(prompt.includes("天体物理辐射机制"));
    assert.ok(prompt.includes("多信使对应体"));
    assert.ok(prompt.includes("研究效用"));
    assert.ok(prompt.includes("不以“是否突破”作为唯一标准"));
    assert.ok(prompt.includes("与高能瞬变及本方向无实质联系"));
    assert.ok(prompt.includes("own_direction"));
    assert.doesNotMatch(prompt, /优先评为\s*must_read/u);
    assert.doesNotMatch(prompt, /不够决定性的增量工作/u);
    assert.doesNotMatch(prompt, /满足(?:以下)?(?:五条)?.{0,6}其一|OR 关系|五条并列/u);
    assert.match(prompt, /不是前置门槛/u);
    // Abstract stage cannot finalize Must Read; schema offers candidate flag, not must_read priority
    assert.match(prompt, /摘要阶段.*不得.*must_read/su);
    assert.ok(prompt.includes("must_read_candidate"));
    assert.doesNotMatch(prompt, /"priority":\s*"must_read"/u);
    assert.doesNotMatch(prompt, /"must_read"\s*\|\s*"worth_knowing"/u);
  }
});

test("normalizeTriageOutput caps abstract-level must_read to worth_knowing candidate and keeps own_direction", () => {
  const entry = {
    arxiv_id: "2611.33324",
    revision: 1,
    title: "NuSrcAgent: An AI Agent for High-Energy Neutrino Source Searches",
    categories: ["astro-ph.HE"],
    abstract: "We present an AI agent for high-energy neutrino source searches on IceCube data.",
  };
  const capped = normalizeTriageOutput(
    { priority: "must_read", own_direction: true, reason: "Strong IceCube method", result: "r" },
    entry
  );
  assert.equal(capped.priority, "worth_knowing");
  assert.equal(capped.must_read_candidate, true);
  assert.equal(capped.own_direction, true);
  assert.deepEqual(capped.inspected_sections, ["Abstract"]);

  // Plain worth_knowing is not flagged as a candidate
  const plain = normalizeTriageOutput(
    { priority: "worth_knowing", own_direction: false, reason: "FRB DM catalog" },
    entry
  );
  assert.equal(plain.priority, "worth_knowing");
  assert.notEqual(plain.must_read_candidate, true);

  // Model-emitted candidate flag is honored only for non-skip and stays boolean
  const flagged = normalizeTriageOutput(
    { priority: "worth_knowing", must_read_candidate: true, reason: "candidate" },
    entry
  );
  assert.equal(flagged.must_read_candidate, true);

  // skip never carries a candidate flag and still forces own_direction false
  const skip = normalizeTriageOutput(
    { priority: "skip", own_direction: true, must_read_candidate: true, reason: "off-domain" },
    entry
  );
  assert.equal(skip.priority, "skip");
  assert.equal(skip.own_direction, false);
  assert.equal(Object.hasOwn(skip, "must_read_candidate"), false);
});

test("triageBatch caps must_read from both the single-paper and micro-batch model paths", async () => {
  const frb = {
    arxiv_id: "2609.10001",
    revision: 1,
    title: "Repeating FRB in a magnetar nebula",
    categories: ["astro-ph.HE"],
    abstract: "We report radio observations of a repeating Fast Radio Burst in a magnetar nebula.",
  };
  const sn = {
    arxiv_id: "2609.10002",
    revision: 1,
    title: "Shock breakout in dense CSM",
    categories: ["astro-ph.HE"],
    abstract: "Numerical simulations of shock breakout radiation in dense circumstellar matter.",
  };

  // Single-paper path (batchSize 1)
  const single = await triageBatch([frb], {
    batchSize: 1,
    modelCall: async () =>
      JSON.stringify({
        priority: "must_read",
        own_direction: false,
        reason: "key FRB result",
        result: "x",
        problem: "y",
        method: "z",
        evidence: [{ section: "Abstract", quote: frb.abstract, supports: ["reason"] }],
      }),
  });
  assert.equal(single.get(frb.arxiv_id).priority, "worth_knowing");
  assert.equal(single.get(frb.arxiv_id).must_read_candidate, true);

  // Micro-batch fallback to per-paper calls when the batch output is malformed
  const fallback = await triageBatch([frb, sn], {
    batchSize: 2,
    modelCall: async ({ prompt }) =>
      prompt.includes("批量摘要初筛")
        ? "not json"
        : JSON.stringify({ priority: "must_read", reason: "key result", result: "x" }),
  });
  for (const id of [frb.arxiv_id, sn.arxiv_id]) {
    assert.equal(fallback.get(id).priority, "worth_knowing");
    assert.equal(fallback.get(id).must_read_candidate, true);
  }
});

test("deterministicTriageFilter does not skip 本方向 papers without astro-ph.HE", () => {
  const neutrinoInCo = {
    arxiv_id: "2611.99911",
    revision: 1,
    title: "High-energy neutrino sources and catalog stacking constraints from IceCube",
    categories: ["astro-ph.CO", "hep-ph"],
    abstract: "We perform stacking searches for astrophysical high-energy neutrino sources.",
  };
  assert.equal(deterministicTriageFilter(neutrinoInCo), null);

  const offDomainEp = {
    arxiv_id: "2611.99912",
    revision: 1,
    title: "Hot Jupiters atmospheric transmission spectrum",
    categories: ["astro-ph.EP"],
    abstract: "Exoplanet atmosphere transmission.",
  };
  const skipped = deterministicTriageFilter(offDomainEp);
  assert.equal(skipped.priority, "skip");
  assert.equal(skipped.own_direction, false);
});

test("normalizeTriageOutput and triageBatch persist own_direction, force false on skip, and fallback deterministically", async () => {
  const entry261133319 = {
    arxiv_id: "2611.33319",
    revision: 1,
    title:
      "A Tale of Two Type IIb Supernovae: Radio-loud and Radio-silent Candidate Counterparts to Sub-solar Mass Gravitational-wave Triggers",
    categories: ["astro-ph.HE"],
    abstract:
      "Deep VLA radio observations of SN 2025adtq exclude jet models for a candidate counterpart to sub-solar GW trigger S251112cm.",
  };

  const skipForcedFalse = normalizeTriageOutput(
    {
      priority: "skip",
      own_direction: true,
      reason: "Off-domain",
      evidence: [
        { section: "Abstract", quote: "Deep VLA radio observations", supports: ["reason"] },
      ],
    },
    entry261133319
  );
  assert.equal(skipForcedFalse.own_direction, false);

  const omittedFallbackTrue = normalizeTriageOutput(
    {
      priority: "worth_knowing",
      reason: "Strong radio upper limit excluding jet models for GW candidate counterpart.",
      result: "Excludes jet afterglow models.",
      problem: "Whether candidate SN hosts a relativistic jet.",
      method: "VLA 6-10 GHz observations.",
      evidence: [
        { section: "Abstract", quote: "exclude jet models", supports: ["reason", "result"] },
      ],
    },
    entry261133319
  );
  assert.equal(omittedFallbackTrue.own_direction, true);

  const genericFrbEntry = {
    arxiv_id: "2611.99913",
    revision: 1,
    title: "Dispersion measure variations of repeating FRB 20240114A",
    categories: ["astro-ph.HE"],
    abstract: "We measure burst rates and dispersion measures of FRB 20240114A.",
  };

  const batchResults = await triageBatch([entry261133319, genericFrbEntry], {
    batchSize: 2,
    concurrency: 1,
    modelCall: async () =>
      JSON.stringify([
        {
          arxiv_id: "2611.33319",
          priority: "worth_knowing",
          reason: "Radio constraint on GW SN counterpart",
          quote: "exclude jet models for a candidate counterpart",
        },
        {
          arxiv_id: "2611.99913",
          priority: "worth_knowing",
          own_direction: false,
          reason: "Incremental FRB DM monitoring",
          quote: "measure burst rates and dispersion measures",
        },
      ]),
  });
  assert.equal(batchResults.get("2611.33319").own_direction, true);
  assert.equal(batchResults.get("2611.99913").own_direction, false);
});
