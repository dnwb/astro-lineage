/**
 * scripts/arxiv-triage.mjs
 *
 * Deep module for paper triage (初筛).
 * Encapsulates:
 * 1. Deterministic pre-filter seam (scripts/arxiv-triage-filter.mjs)
 * 2. Asymmetric triage prompt construction (compact for skip, detailed for candidates)
 * 3. Output normalization and evidence verification for abstract screening
 */

import { deterministicTriageFilter } from "./arxiv-triage-filter.mjs";
import { safeParseJson } from "./pipeline-evidence-gate.mjs";
import { cleanTitleZh } from "../src/domain/paper-translation.mjs";
import {
  ABSTRACT_STAGE_PRIORITY_RULE_TEXT,
  formatCausalContextGuidance,
  formatDomainCriteriaBlock,
  resolveOwnDirection,
} from "../src/domain/academic-domain.mjs";

export function buildTriagePrompt(entry, { causalContext = "" } = {}) {
  const causalBlock = formatCausalContextGuidance(causalContext);
  return `阶段：摘要初筛（Triage）。
目标：评估论文是否属于${formatDomainCriteriaBlock()}
这里不是最终正文推荐，非 skip 候选之后还必须通过正文阅读门槛。
${ABSTRACT_STAGE_PRIORITY_RULE_TEXT}
${causalBlock}
arXiv ID: ${entry.arxiv_id} (v${entry.revision})
标题: ${entry.title}
作者: ${(entry.authors || []).join(", ")}
主分类: ${entry.primary_category || (entry.categories || [])[0] || "unknown"}
所有分类: ${(entry.categories || []).join(", ")}
摘要:
${entry.abstract}

【严格非对称返回规范（严格返回 JSON，不得附加 Markdown 代码块外文本）】：
1. 若论文与高能瞬变及本方向核心方向无实质联系（skip）：
严格返回如下精简格式：
{
  "priority": "skip",
  "own_direction": false,
  "reason": "1-2 concise sentences in English explaining why it is off-domain",
  "result": "unknown",
  "problem": "unknown",
  "method": "unknown",
  "reading_entry": "Abstract",
  "research_progress": "unknown",
  "assumptions": [],
  "limits": [],
  "inspected_sections": ["Abstract"],
  "evidence": [
    {
      "section": "Abstract",
      "quote": "Short exact verbatim quote from abstract (12–200 characters)",
      "supports": ["reason", "result"]
    }
  ]
}

2. 若论文属于领域内且值得了解（worth_knowing；摘要阶段不得返回 must_read，可能达到 Must Read 的请设 must_read_candidate: true）：
严格返回如下结构化格式：
{
  "priority": "worth_knowing",
  "must_read_candidate": true 或 false,
  "own_direction": true 或 false,
  "reason": "1-2 concise sentences in English explaining scientific value and relevance",
  "result": "Main physical findings in English (unknown if unconfirmed)",
  "problem": "Core scientific problem investigated (unknown if unconfirmed)",
  "method": "Methods or instruments used in English (unknown if unconfirmed)",
  "reading_entry": "Suggested reading entry point or section in abstract",
  "research_progress": "Physical delta or scaling relation (unknown if unconfirmed)",
  "assumptions": ["Explicit model assumptions in English; empty array if none"],
  "limits": ["Explicit scope or limitations in English; empty array if none"],
  "inspected_sections": ["Abstract"],
  "evidence": [
    {
      "section": "Abstract",
      "quote": "Short exact verbatim quote from abstract (12–200 characters)",
      "supports": ["reason", "result", "problem", "method", "research_progress"]
    }
  ]
}
摘录必须是输入摘要中的连续原文；supports 只列该摘录确实支持的字段。`;
}

function isUnknown(value) {
  return (
    typeof value === "string" &&
    /^(?:unknown|not stated|not specified|未说明|未知)$/iu.test(value.trim())
  );
}

export function normalizeTriageOutput(parsed, entry = null) {
  if (!parsed || typeof parsed !== "object") return parsed;
  const title_zh =
    typeof parsed.title_zh === "string" && parsed.title_zh.trim()
      ? cleanTitleZh(parsed.title_zh)
      : undefined;

  if (parsed.priority === "skip") {
    const evidence = Array.isArray(parsed.evidence) ? parsed.evidence : [];

    return {
      priority: "skip",
      own_direction: false,
      ...(title_zh ? { title_zh } : {}),
      reason:
        typeof parsed.reason === "string" && parsed.reason.trim()
          ? parsed.reason.trim()
          : "与高能瞬变天体物理及致密天体重点研究方向无实质联系。",
      result:
        typeof parsed.result === "string" && !isUnknown(parsed.result) ? parsed.result : "unknown",
      problem:
        typeof parsed.problem === "string" && !isUnknown(parsed.problem)
          ? parsed.problem
          : "unknown",
      method:
        typeof parsed.method === "string" && !isUnknown(parsed.method) ? parsed.method : "unknown",
      reading_entry: typeof parsed.reading_entry === "string" ? parsed.reading_entry : "摘要",
      research_progress:
        typeof parsed.research_progress === "string" && !isUnknown(parsed.research_progress)
          ? parsed.research_progress
          : "unknown",
      assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions : [],
      limits: Array.isArray(parsed.limits) ? parsed.limits : [],
      inspected_sections: ["Abstract"],
      evidence: evidence.map((item) => ({
        section: "Abstract",
        quote: String(item?.quote || "").trim(),
        supports:
          Array.isArray(item?.supports) && item.supports.length > 0
            ? Array.from(new Set([...item.supports, "reason", "result"]))
            : ["reason", "result"],
      })),
      filter_source: parsed.filter_source || "llm_asymmetric",
    };
  }

  // Hard gate B: abstract-only triage can never finalize must_read. A must_read verdict (or an
  // explicit candidate flag) is kept as an optional `must_read_candidate` marker on a Follow record;
  // promotion happens only after a passing full-body read (see arxiv-ai-analyzer buildAnalysisRecord).
  const mustReadCandidate = parsed.priority === "must_read" || parsed.must_read_candidate === true;
  const priority = parsed.priority === "must_read" ? "worth_knowing" : parsed.priority;

  // For worth_knowing, ensure defaults, own_direction fallback, and evidence normalization
  const ownDirection = resolveOwnDirection(parsed, {
    ...(entry || {}),
    priority,
    analysis: parsed,
  });

  const { must_read_candidate: _ignored, ...rest } = parsed;
  return {
    ...rest,
    priority,
    ...(mustReadCandidate ? { must_read_candidate: true } : {}),
    own_direction: ownDirection,
    ...(title_zh ? { title_zh } : {}),
    result: typeof parsed.result === "string" ? parsed.result : "unknown",
    problem: typeof parsed.problem === "string" ? parsed.problem : "unknown",
    method: typeof parsed.method === "string" ? parsed.method : "unknown",
    reading_entry: typeof parsed.reading_entry === "string" ? parsed.reading_entry : "摘要",
    research_progress:
      typeof parsed.research_progress === "string" ? parsed.research_progress : "unknown",
    assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions : [],
    limits: Array.isArray(parsed.limits) ? parsed.limits : [],
    inspected_sections: ["Abstract"],
    evidence: Array.isArray(parsed.evidence)
      ? parsed.evidence.map((item) => ({
          section: "Abstract",
          quote: String(item?.quote || "").trim(),
          supports: Array.isArray(item?.supports) ? item.supports : ["reason", "result"],
        }))
      : [],
  };
}

/**
 * Deep triage interface.
 * Returns normalized triage decision object.
 */
export async function triagePaper(entry, { modelCall }) {
  // Tier 1: Deterministic Heuristic Pre-Filter Seam
  const preFiltered = deterministicTriageFilter(entry);
  if (preFiltered) {
    return preFiltered;
  }

  // Tier 2: LLM Asymmetric Screening
  const prompt = buildTriagePrompt(entry);
  const rawOutput = await modelCall({
    stage: "abstract",
    prompt,
    entry,
  });

  return rawOutput;
}

export function cleanJsonContent(raw) {
  let cleaned = String(raw ?? "").trim();
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/iu, "")
    .replace(/\s*```$/u, "")
    .trim();
  return cleaned;
}

export function safeParseTriageJson(raw) {
  return safeParseJson(raw);
}

export function buildBatchTriagePrompt(entries, { causalContextFor = null } = {}) {
  let hasCausalContext = false;
  const paperBlocks = entries
    .map((entry, idx) => {
      const causalContext = causalContextFor ? causalContextFor(entry) : "";
      if (causalContext) hasCausalContext = true;
      const causalBlock = causalContext ? `参考相关经典因果链条：\n${causalContext}\n` : "";
      return `--- 论文 [${idx + 1}/${entries.length}] ---
arXiv ID: ${entry.arxiv_id} (v${entry.revision})
标题: ${entry.title}
分类: ${(entry.categories || []).join(", ")}
摘要:
${entry.abstract}
${causalBlock}`;
    })
    .join("\n");

  const causalRule = hasCausalContext
    ? formatCausalContextGuidance("（见各篇参考相关经典因果链条）").trim()
    : "";

  return `阶段：批量摘要初筛（Batch Triage）。
目标：逐篇评估下列 ${entries.length} 篇论文是否属于${formatDomainCriteriaBlock()}
${ABSTRACT_STAGE_PRIORITY_RULE_TEXT}
${causalRule}

待评估论文列表：
${paperBlocks}

【返回规范】：
必须严格返回且仅返回一个合法的 JSON 数组，包含恰好 ${entries.length} 个对象，对应上述各篇论文的判定：
[
  {
    "arxiv_id": "论文的精确 arXiv 编号，如 2609.12345",
    "priority": "worth_knowing" | "skip",
    "must_read_candidate": true | false,
    "own_direction": true | false,
    "reason": "1-2 concise sentences in English explaining assessment rationale (or why off-domain if skip)",
    "quote": "Short exact verbatim quote from abstract (12–200 characters)",
    "result": "Main scientific finding in English (unknown if skip)",
    "problem": "Investigated problem in English (unknown if skip)",
    "method": "Methods/instruments in English (unknown if skip)",
    "reading_entry": "Suggested reading entry point (default 'Abstract')"
  }
]
摘录必须从对应论文的摘要中逐字复制。不得在 JSON 前后输出任何非 JSON 文本。`;
}

export async function triageBatch(
  entries,
  { modelCall, batchSize = 4, concurrency = 3, causalContextFor = null } = {}
) {
  const results = new Map();
  const needModel = [];

  // Tier 0: Deterministic Pre-Filter Seam
  for (const entry of entries) {
    const preFiltered = deterministicTriageFilter(entry);
    if (preFiltered) {
      results.set(entry.arxiv_id, normalizeTriageOutput(preFiltered, entry));
    } else {
      needModel.push(entry);
    }
  }

  if (needModel.length === 0) {
    return results;
  }

  // Tier 1: Micro-Batched LLM Triage
  const batches = [];
  for (let i = 0; i < needModel.length; i += batchSize) {
    batches.push(needModel.slice(i, i + batchSize));
  }

  async function triageSingleEntry(entry) {
    try {
      const raw = await modelCall({
        stage: "abstract",
        prompt: buildTriagePrompt(entry, {
          causalContext: causalContextFor ? causalContextFor(entry) : "",
        }),
        entry,
      });
      const parsed = safeParseTriageJson(raw);
      results.set(entry.arxiv_id, normalizeTriageOutput(parsed, entry));
    } catch (err) {
      results.set(entry.arxiv_id, { error: err });
    }
  }

  let batchCursor = 0;
  async function batchWorker() {
    while (batchCursor < batches.length) {
      const batch = batches[batchCursor++];
      if (batch.length === 1) {
        await triageSingleEntry(batch[0]);
        continue;
      }

      try {
        const prompt = buildBatchTriagePrompt(batch, { causalContextFor });
        const raw = await modelCall({
          stage: "abstract",
          prompt,
          entry: batch[0],
        });

        const parsedArray = safeParseTriageJson(raw);
        if (!Array.isArray(parsedArray)) {
          throw new Error("Batch triage output is not an array");
        }

        const parsedById = new Map();
        for (const item of parsedArray) {
          if (item?.arxiv_id) {
            parsedById.set(String(item.arxiv_id).trim(), item);
          }
        }

        for (const entry of batch) {
          const item =
            parsedById.get(entry.arxiv_id) ||
            parsedById.get(entry.arxiv_id.replace(/^arxiv:/i, ""));
          if (
            !item ||
            !["must_read", "worth_knowing", "skip"].includes(item?.priority) ||
            !item?.reason
          ) {
            await triageSingleEntry(entry);
          } else {
            const abstractText = String(entry.abstract || "");
            const quote = String(item.quote || "").trim();
            const validQuote =
              quote.length >= 10 && abstractText.includes(quote)
                ? quote
                : abstractText.slice(0, Math.min(100, abstractText.length));

            const structured = {
              priority: item.priority,
              ...(typeof item.own_direction === "boolean"
                ? { own_direction: item.own_direction }
                : {}),
              ...(item.must_read_candidate === true ? { must_read_candidate: true } : {}),
              reason: item.reason,
              result: item.result || "unknown",
              problem: item.problem || "unknown",
              method: item.method || "unknown",
              reading_entry: item.reading_entry || "摘要",
              research_progress: item.research_progress || "unknown",
              assumptions: Array.isArray(item.assumptions) ? item.assumptions : [],
              limits: Array.isArray(item.limits) ? item.limits : [],
              inspected_sections: ["Abstract"],
              evidence: [
                {
                  section: "Abstract",
                  quote: validQuote,
                  supports:
                    item.priority === "skip"
                      ? ["reason", "result"]
                      : ["reason", "result", "problem", "method"],
                },
              ],
            };
            results.set(entry.arxiv_id, normalizeTriageOutput(structured, entry));
          }
        }
      } catch {
        // Multi-paper batch failed -> fallback to individual calls
        for (const entry of batch) {
          try {
            const singleRaw = await modelCall({
              stage: "abstract",
              prompt: buildTriagePrompt(entry),
              entry,
            });
            const singleParsed = safeParseTriageJson(singleRaw);
            results.set(entry.arxiv_id, normalizeTriageOutput(singleParsed, entry));
          } catch (singleErr) {
            results.set(entry.arxiv_id, { error: singleErr });
          }
        }
      }
    }
  }

  const workerCount = Math.min(concurrency, batches.length);
  await Promise.all(Array.from({ length: workerCount }, () => batchWorker()));

  return results;
}
