/**
 * src/domain/academic-domain.mjs
 *
 * Domain-Driven Design (DDD) configuration layer for AstroLineage.
 * Decouples astrophysical taxonomy, prompt templates, deterministic triage filters,
 * and scientific transient event matching from runtime execution engines.
 */

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Checks whether a figure's local asset file actually exists in the public directory.
 * Uses process.cwd() so it remains accurate even when bundled by Vite/Astro SSR into dist/_astro/.
 *
 * @param {object} fig
 * @returns {boolean}
 */
export function hasVerifiedFigureAsset(fig) {
  const src = fig?.url || fig?.image_url || "";
  if (!src || typeof src !== "string") return false;
  if (src.startsWith("http://") || src.startsWith("https://")) return true;
  const cleanRel = src.replace(/^\/+/u, "");
  return existsSync(join(resolve("public"), cleanRel));
}

// 1. Scientific Taxonomy & Phenomenon Tags
export const SCIENTIFIC_TAGS = [
  { id: "ALL", label: "All", englishLabel: "All" },
  { id: "MUST_READ", label: "Must Read ⭐", englishLabel: "Must Read" },
  { id: "WORTH_KNOWING", label: "Followed 📌", englishLabel: "Followed" },
  {
    id: "FRB",
    label: "Fast Radio Burst",
    englishLabel: "Fast Radio Burst",
    pattern: /\b(?:FRB|fast radio burst|plasma lens|法拉第|快速射电暴|等离子体透镜)\b/i,
  },
  {
    id: "GRB",
    label: "Gamma-Ray Burst & Jets",
    englishLabel: "Gamma-Ray Burst & Jets",
    pattern:
      /\b(?:GRB|gamma[- ]ray burst|relativistic jet|afterglow|cocoon|collapsar|伽马暴|相对论喷流|余辉)\b/i,
  },
  {
    id: "SN",
    label: "Supernova & CSM",
    englishLabel: "Supernova & CSM",
    pattern:
      /\b(?:supernov[ae]|circumstellar|\bCSM\b|shock breakout|shock cooling|前身星|超新星|星周介质|激波突破)\b/i,
  },
  {
    id: "GW",
    label: "Gravitational Waves & Compact Objects",
    englishLabel: "Gravitational Waves & Compact Objects",
    pattern:
      /\b(?:gravitational[- ]wave|kilonova|binary neutron star|neutron star merger|千新星|双中子星并合|引力波)\b/i,
  },
  {
    id: "MAG",
    label: "Magnetars & Pulsars",
    englishLabel: "Magnetars & Pulsars",
    pattern:
      /\b(?:magnetar|pulsar wind|intrabinary shock|spider pulsar|SGR|AXP|磁星|脉冲星风|蜘蛛脉冲星)\b/i,
  },
  {
    id: "TDE",
    label: "Tidal Disruption Events",
    englishLabel: "Tidal Disruption Events",
    pattern: /\b(?:tidal disruption|\bTDE\b|潮汐瓦解|黑洞潮汐)\b/i,
  },
  {
    id: "MULTI",
    label: "Multi-Messenger & Neutrinos",
    englishLabel: "Multi-Messenger & Neutrinos",
    pattern: /\b(?:neutrino|multi[- ]messenger|IceCube|高能中微子|多信使)\b/i,
  },
];

export const TOPIC_FILTER_SPECS = [
  { id: "FRB", label: "Fast Radio Bursts (FRB)", short: "FRB", emoji: "⚡" },
  { id: "SN", label: "Supernovae & CSM (SN)", short: "SN / CSM", emoji: "💥" },
  { id: "GRB", label: "Gamma-Ray Bursts & Jets (GRB)", short: "GRB Jets", emoji: "🌌" },
  { id: "GW", label: "Gravitational Waves (GW)", short: "GW / Binaries", emoji: "🌊" },
  { id: "MAG", label: "Magnetars & Pulsars (MAG)", short: "Magnetars", emoji: "🧲" },
  { id: "TDE", label: "Tidal Disruption Events (TDE)", short: "TDE", emoji: "🕳️" },
  { id: "MULTI", label: "Multi-Messenger & Neutrinos", short: "Multi-Messenger", emoji: "🛰️" },
];

// 2. Transient Observational Identifier Regexes (for Scientific Event Clustering)
export const TRANSIENT_IDENTIFIER_PATTERNS = [
  // GRBs: e.g. GRB 221009A, GRB 250419A, GRB230307A
  { type: "GRB", regex: /\b(GRB\s*\d{6}[A-Z]?)\b/gi },
  // Einstein Probe: e.g. EP 240315a, EP260119a, EP J223759.5+531421
  { type: "EP", regex: /\b(EP\s*(?:\d{6}[a-z]?|J\d{6}(?:\.\d)?[+-]\d{4,6}))\b/gi },
  // Swift coordinate transients: e.g. Swift J1913.1+1946, Swift J164449.3+573451
  { type: "SWIFT", regex: /\b(Swift\s*J\d{4,6}(?:\.\d+)?[+-]\d{4,6})\b/gi },
  // Supernovae: e.g. SN 2024ggi, SN 1987A, SN 2023ixf (require uppercase SN and 19xx/20xx year)
  { type: "SN", regex: /\b(SN\s*(?:19|20)\d{2}[A-Za-z]{1,4})\b/g },
  // Astronomical Transients: e.g. AT 2024ggi, AT2018hyz, AT 2020mrf (require uppercase AT and 19xx/20xx year)
  { type: "AT", regex: /\b(AT\s*(?:19|20)\d{2}[A-Za-z]{1,4})\b/g },
  // Fast Radio Bursts: e.g. FRB 20240114A, FRB 20121102A, FRB 20190520B, FRB 20180916B
  { type: "FRB", regex: /\b(FRB\s*\d{6,8}[A-Z]?)\b/gi },
  // Gravitational Waves: e.g. GW170817, GW190425, GW230529
  { type: "GW", regex: /\b(GW\s*\d{6}[a-z]?)\b/gi },
  // Soft Gamma Repeaters: e.g. SGR 1935+2154, SGR 1806-20
  { type: "SGR", regex: /\b(SGR\s*\d{4}[+-]\d{2,4})\b/gi },
];

/**
 * Extract transient observational event names from text.
 * Returns normalized unique IDs, e.g. ["GRB 250419A", "SN 2024ggi"]
 */
export function extractTransientIdentifiers(text) {
  if (!text || typeof text !== "string") return [];
  const found = new Set();
  for (const { regex } of TRANSIENT_IDENTIFIER_PATTERNS) {
    const matches = text.matchAll(new RegExp(regex.source, regex.flags));
    for (const match of matches) {
      if (match[1]) {
        // Normalize whitespace e.g. "GRB  221009A" -> "GRB 221009A"
        const normalized = match[1].replace(/\s+/g, " ").toUpperCase();
        found.add(normalized);
      }
    }
  }
  return Array.from(found);
}

/**
 * Parse observational discovery / trigger epoch from standard astronomical transient ID.
 * Returns formatted date string or year string, e.g. "2017-08-17", "2025-04-19", "2024", or null.
 */
export function parseTransientEpoch(eventId) {
  if (!eventId || typeof eventId !== "string") return null;
  const id = eventId.trim();
  let m = id.match(/^GW\s*(\d{2})(\d{2})(\d{2})/i);
  if (m) return `20${m[1]}-${m[2]}-${m[3]}`;
  m = id.match(/^GRB\s*(\d{2})(\d{2})(\d{2})/i);
  if (m) return `${parseInt(m[1], 10) > 50 ? "19" : "20"}${m[1]}-${m[2]}-${m[3]}`;
  m = id.match(/^EP\s*(\d{2})(\d{2})(\d{2})/i);
  if (m) return `20${m[1]}-${m[2]}-${m[3]}`;
  m = id.match(/^(?:SN|AT)\s*(\d{4})/i);
  if (m) return m[1];
  m = id.match(/^FRB\s*(\d{4}|\d{2})(\d{2})(\d{2})/i);
  if (m) {
    const yr = m[1].length === 4 ? m[1] : `${parseInt(m[1], 10) > 50 ? "19" : "20"}${m[1]}`;
    return `${yr}-${m[2]}-${m[3]}`;
  }
  return null;
}

/**
 * Assign scientific tags to a paper item based on title, problem, and reason.
 */
export function matchScientificTags(item) {
  const analysisObj = item?.analysis?.analysis || item?.analysis || {};
  const text = [
    item?.title || "",
    analysisObj.problem || "",
    analysisObj.reason || "",
    analysisObj.result || "",
  ].join(" ");

  const tags = [];
  for (const tag of SCIENTIFIC_TAGS) {
    if (tag.pattern && tag.pattern.test(text)) {
      tags.push(tag.id);
    }
  }
  return tags;
}

// 3. System Prompt, Core Domain & Must Read SSOT
export const OWN_DIRECTION_TOPICS = Object.freeze([
  "宇宙线的加速、传播与成分",
  "高能中微子源（含 AGN、点源与成组搜寻，以及相应方法/工具）",
  "天体物理辐射机制（含喷流、激波、周星介质等辐射过程）",
  "与上述紧密相关的多信使对应体",
]);

export const OWN_DIRECTION_SCOPE_TEXT = OWN_DIRECTION_TOPICS.join("；");

export const HE_TRANSIENT_CORE_TEXT =
  "FRB/PRS 及其周围环境、超新星中心引擎、激波破越与周星介质相互作用、平台期、光电离与色散测量、相对论喷流、中微子及致密天体高能观测";

export const CORE_DOMAIN_SCOPE_TEXT = `高能瞬变天体物理及本方向核心研究方向：${HE_TRANSIENT_CORE_TEXT}；并明确纳入本方向主题：${OWN_DIRECTION_SCOPE_TEXT}。`;

/**
 * Informal examples of research utility. They illustrate what "useful" can look like;
 * they are NOT a required checklist and must never be presented as a hard OR gate.
 */
export const MUST_READ_CRITERIA = Object.freeze([
  "新观测或新样本会改变或显著收紧现有图景",
  "提出可被采用或检验的新机制、模型或标度律",
  "方法或工具实质改变本领域的分析方式，而不只是复现或封装",
  "强约束或未探测结果排除了核心方向里原先仍成立的情景",
  "对已有因果链条节点有实质性推进",
]);

export const PRIMARY_QUESTION_KINDS = Object.freeze([
  "astrophysical_core",
  "non_goal_bsm_probe",
  "off_domain",
  "peripheral_he",
]);

/**
 * Single registry of explicit non-goals (primary scientific questions we do not pursue,
 * even when they use GRB, AGN, IceCube, or UHECR observations as probes).
 */
export const NON_GOAL_RULES = Object.freeze([
  {
    id: "bsm_fundamental_physics_probe",
    kind: "non_goal_bsm_probe",
    titlePattern:
      /\b(?:lorentz\s+invariance\s+violation|lorentz[- ]invariance\s+violation|lorentz[- ]symmetry\s+(?:violation|tests?)|tests?\s+of\s+lorentz\s+(?:invariance|symmetry)|cpt\s+violation|quantum\s+gravity\s+(?:tests?|phenomenology)|photon[- ]alp\s+mixing|axion[- ]like\s+particles?|dark\s+matter\s+(?:decay|annihilation))\b/iu,
    promptLabel:
      "基础物理与新物理探针（LIV/洛伦兹对称性破缺、量子引力、CPT 破缺、ALP/轴子-光子混合、暗物质衰变/湮灭等），即使借用 GRB/AGN/IceCube/UHECR 作为观测载体",
    reason:
      "论文主科学问题是检验基础物理或新物理假设，高能瞬变/信使仅作为观测探针，不属于天体物理源、加速、传播介质或辐射机制方向。",
  },
]);

export const NON_GOALS_TEXT = `负向边界（Non-goals，先判主科学问题再评效用）：
在评估研究效用之前，必须先归类论文的主科学问题（primary_question_kind）：
- astrophysical_core：解释或测量天体源、中心引擎、加速、传播介质、辐射机制或相关多信使对应体本身。
- non_goal_bsm_probe：${NON_GOAL_RULES.map((rule) => rule.promptLabel).join("；")}。此类工作一律判 skip、own_direction: false，不得因载体词或统计约束严谨而放行。
- off_domain：与高能瞬变及本方向无实质联系的常规天体物理或工程标定，一律判 skip、own_direction: false。
- peripheral_he：属于 astro-ph.HE，但不在上述核心研究方向内，最高只评 worth_knowing，own_direction: false。`;

export const MUST_READ_CRITERIA_TEXT = `Must Read 判定标准：
1. 两道硬门槛（缺一不可）：
   - 先属于核心研究方向（上述高能瞬变方向或本方向主题，且 primary_question_kind 为 astrophysical_core）；领域外或负向边界工作一律 skip。
   - 必须通过正文文本证据门槛：依据完整正文文本与可核验摘录判断，不得只依据摘要定为 must_read；摘要阶段最多把论文标为 Must Read 候选（priority 记为 worth_knowing，并设 must_read_candidate: true）。
2. 通过两道硬门槛后，按研究效用判断：不以“是否突破”作为唯一标准。增量观测、理论限制、方法改进和能检验研究假设的结果都可能有用。
3. 下列仅为研究效用的非正式示例，不是必须命中的清单，不得作为硬性 OR 门槛：
${MUST_READ_CRITERIA.map((item) => `   - ${item}`).join("\n")}
4. 因果链条仅作加分或参考，不是前置门槛，也不享有优先升格的特权；仅仅把因果链条文献作背景引用不构成升格理由。
5. 整体不得无差别放水；但属于本方向的方法/工具论文与强约束/未探测排除情景论文同样按研究效用评级，不得被系统性低估。`;

export const PRIORITY_DEFINITIONS_TEXT = `分级定义：
- must_read：属于核心研究方向、通过正文证据门槛，且按研究效用值得作为 Must Read。
- worth_knowing（Follow）：属于领域内、值得了解，但尚未同时满足两道硬门槛与研究效用标准、因而还不能定为 Must Read 的工作。
- skip：与高能瞬变及本方向无实质联系，或主科学问题命中负向边界（non_goal_bsm_probe / off_domain）。`;

/**
 * Abstract/batch triage may only mark a Must Read candidate. The pipeline enforces this
 * (normalizeTriageOutput caps must_read); this text tells the model the same rule.
 */
export const ABSTRACT_STAGE_PRIORITY_RULE_TEXT = `摘要阶段规则：摘要阶段不得最终定为 must_read（未读正文，无法通过正文文本证据门槛）。若认为论文可能达到 Must Read 的研究效用，请将 priority 记为 worth_knowing，并设 must_read_candidate: true；是否升格为 must_read 只在随后的正文阅读中决定。`;

/**
 * Shared SSOT domain + priority criteria prompt block used by triage and body prompts.
 *
 * @param {object} [options]
 * @param {boolean} [options.includeOwnDirectionRule=true]
 * @returns {string}
 */
export function formatDomainCriteriaBlock({ includeOwnDirectionRule = true } = {}) {
  const ownRule = includeOwnDirectionRule
    ? `\n同时判定是否属于「本方向」（own_direction: true|false）：仅当论文符合以下四个主题之一时设 own_direction 为 true（${OWN_DIRECTION_SCOPE_TEXT}）；skip/领域外论文必须设 own_direction 为 false。`
    : "";
  return `${CORE_DOMAIN_SCOPE_TEXT}
${NON_GOALS_TEXT}
${MUST_READ_CRITERIA_TEXT}
${PRIORITY_DEFINITIONS_TEXT}${ownRule}`;
}

/**
 * Shared guidance block for causal-chain context across triage and body reading prompts.
 * Causal-chain context is a plus/reference only: not a prerequisite and not a privileged upgrade path.
 *
 * @param {string} causalContext
 * @param {object} [options]
 * @param {boolean} [options.includeAnchorContract=false]
 * @returns {string}
 */
export function formatCausalContextGuidance(causalContext, { includeAnchorContract = false } = {}) {
  if (!causalContext || typeof causalContext !== "string" || !causalContext.trim()) return "";
  const anchorSuffix = includeAnchorContract
    ? "；当正文结果确实实质作用于给定节点时，请在 causal_anchor 中严格引用给定 stage_id 与 work_slug"
    : "";
  return `\n参考相关经典因果链条（Top 相关文献阶段，仅作加分或参考；因果链条不是前置门槛，也不享有优先升格的特权，未命中因果链节点的核心方向/本方向论文同样按研究效用评级；仅将经典文献作背景引用不构成升格理由${anchorSuffix}）：\n${causalContext}\n`;
}

export const ASTROPHYSICS_SYSTEM_PROMPT = `你是高能瞬变天体物理研究组的论文筛选与研读助手。${CORE_DOMAIN_SCOPE_TEXT}

${NON_GOALS_TEXT}

按研究效用判断相关性：
${MUST_READ_CRITERIA_TEXT}

${PRIORITY_DEFINITIONS_TEXT}
输入中出现的教师优先论文只影响处理顺序，不能决定 priority。

不得补写来源中没有的信息。需要输出原文中可逐字核对的短证据摘录和对应实际章节标题；无法判断的字段写 unknown。所有论文事实都要能由给定材料支持。

【数学物理与核心公式呈现要求】：
对于理论推导、辐射机制、数值解或观测标度律论文，凡原文能用公式或标度关系更清晰呈现物理本质的内容（如光度 $L_{\\rm iso}$、特征时延 $t_{\\rm delay} \\propto \\nu^{-2}$、辐射效率 $\\eta$、临界磁场 $B$、洛伦兹因子 $\\Gamma$、质量损失率 $\\dot{M}$、能谱指数 $\\alpha, \\beta$ 等），在 result、method、research_progress 等研读字段中必须优先以标准 LaTeX 行内公式（如 $...$）或块级公式（$$...$$）精准呈现，切忌用模糊笼统的定性文字替代清晰的数学物理表述。注意在输出 JSON 字符串时反斜杠必须做合法转义（如 $\\\\nu$, $\\\\times$, \\\\mathrm{...}）。`;

// 4. Deterministic Triage Skip Rules & Own-Direction Classifier
export const DETERMINISTIC_SKIP_RULES = [
  {
    categoryPrefix: "astro-ph.EP",
    keywords:
      /\b(?:exoplanets?|hot jupiters?|transit transmission|habitable zone|planetary atmospheres?|sub-neptunes?|protoplanetary disks?|asteroids?|meteoroids?|lunar surface|orbital debris)\b/i,
    reason:
      "论文属于行星科学、太阳系小天体或系外行星大气方向，与高能瞬变及本方向（宇宙线、高能中微子源、天体物理辐射机制及相关多信使对应体）无实质联系。",
  },
  {
    categoryPrefix: "astro-ph.SR",
    keywords:
      /\b(?:helioseismology|solar corona|solar wind|sunspots?|solar cycle|chromosphere|solar active region)\b/i,
    reason: "论文属于太阳与日球物理观测方向，与高能瞬变及本方向无实质联系。",
  },
  {
    categoryPrefix: "astro-ph.CO",
    keywords:
      /\b(?:baryon acoustic oscillations|cosmic microwave background|dark energy survey|weak lensing cosmic shear|dark matter halo mass function)\b/i,
    reason: "论文属于宇宙学大尺度结构与暗能量测量方向，与高能瞬变及本方向无实质联系。",
  },
  {
    categoryPrefix: "astro-ph.IM",
    keywords:
      /\b(?:wavefront sens(?:ing|or)|pointing accuracy|mirror alignment|cryogenic detector readout|fiber positioner|ccd flat[- ]fielding|calibration of the ccd)\b/i,
    reason: "论文属于望远镜工程、光学波前传感或硬件测试标定方向，与高能瞬变及本方向无实质联系。",
  },
];

const OWN_DIRECTION_PATTERNS = {
  // 1. 宇宙线的加速、传播与成分
  cosmicRaysSubject:
    /(?:\b(?:UHECRs?|ultra[- ]high[- ]energy cosmic rays?|cosmic[- ]rays?|pevatrons?|air showers?|extensive air showers?)\b|宇宙线|高能宇宙线)/iu,
  cosmicRaysPhysics:
    /(?:\b(?:accelerat\w*|diffusive shock|shock acceleration|\bDSA\b|Fermi acceleration|propagat\w*|transport|diffus\w*|spallation|composition|mass composition|anisotrop\w*|spectrum|spectral|knee|ankle|hadronic|grammage|rigidity)\b|加速|传播|扩散|成分|能谱|强子)/iu,
  cosmicRaysArtifact:
    /\bcosmic[- ]ray\s+(?:rejection|removal|mitigation|hits?|masks?|cleaning|artifacts?)\b/iu,

  // 2. 高能中微子源（含 AGN、点源与成组搜寻，以及相应方法/工具）
  neutrinoHighEnergy:
    /(?:\b(?:high[- ]energy\s+(?:cosmic\s+)?neutrinos?|astrophysical\s+neutrinos?|cosmic\s+neutrinos?|PeV\s+neutrinos?|TeV\s+neutrinos?|neutrino\s+(?:sources?|point[- ]sources?|stacking|catalogs?|associations?|counterparts?)|IceCube|KM3NeT|Baikal[- ]GVD|P[- ]ONE|TRIDENT|NuSrcAgent)\b|高能中微子|天体物理中微子|中微子源|点源搜寻|成组搜寻)/iu,
  neutrinoSourceContext: /(?:\b(?:neutrinos?|neutrino)\b|中微子)/iu,
  neutrinoHeContext:
    /(?:\b(?:point[- ]sources?|stacking|catalog\s+stacking|\bAGN\b|blazars?|Seyfert|tidal disruption|PeV|TeV|multi[- ]messenger|hadronic|p\\gamma|pp\s+interaction|cosmogenic)\b|点源|成组|活动星系核|多信使)/iu,

  // 3. 天体物理辐射机制（含喷流、激波、周星介质等辐射过程）
  radiationMechanism:
    /(?:\b(?:synchrotron|synchrotron self[- ]Compton|\bSSC\b|inverse Compton|Comptoniz\w*|bremsstrahlung|curvature radiation|pair cascade|photohadronic|photopion|Bethe[- ]Heitler|proton synchrotron|radiation mechanism\w*|emission mechanism\w*|radiative process\w*|non[- ]thermal emission|nonthermal emission)\b|同步辐射|逆康普顿|曲率辐射|辐射机制|辐射过程|非热辐射)/iu,
  radiationContext:
    /(?:\b(?:relativistic|jet|jets|shock|shocks|afterglow|circumstellar|\bCSM\b|magnetosphere|pulsar wind|magnetar|blazar|\bAGN\b|\bGRB\b|compact object|gamma[- ]ray|TeV|PeV|non[- ]thermal|nonthermal|radiation mechanism\w*|emission mechanism\w*|radiative process\w*)\b|喷流|激波|周星介质|星周介质|余辉|脉冲星风|磁星|辐射机制|辐射过程)/iu,
  jetShockCsm:
    /(?:\b(?:relativistic jets?|jet models?|jet[- ]afterglow|afterglows?|shock breakout|shock[- ]cooling|forward shock|reverse shock|bow shock|termination shock|blast wave|circumstellar\s+(?:medium|matter|material|interaction)|\bCSM\b|jet[- ]cocoon|cocoon emission|collimated ejecta)\b|相对论喷流|喷流|激波破越|激波冷却|正激波|反向激波|周星介质|星周介质|余辉)/iu,
  radiativeOutcome:
    /(?:\b(?:emission|radiat\w*|radio|afterglow|luminosity|flux|spectrum|spectra|SED|light[- ]curve|synchrotron|inverse Compton|non[- ]thermal|nonthermal|X[- ]ray|gamma[- ]ray|optical|cooling|breakout|interact\w*|excluding\s+jet|constraining)\b|辐射|光度|能谱|余辉|约束|排除)/iu,

  // 4. 与上述紧密相关的多信使对应体
  multimessengerMarker:
    /(?:\b(?:multi[- ]messenger|gravitational[- ]wave|\bGW\b|kilonov[ae]|counterparts?|LIGO|Virgo|KAGRA|GW\d{6}[a-z]?|S\d{6}[a-z]{1,3})\b|多信使|引力波|千新星|对应体)/iu,
  multimessengerProcess:
    /(?:\b(?:jet|jets|afterglow|ejecta|collimated|shock|circumstellar|\bCSM\b|synchrotron|radio[- ]loud|radio[- ]silent|radio\s+luminosity|radio\s+observations?|non[- ]thermal|high[- ]energy\s+neutrinos?|IceCube|cosmic[- ]rays?|supernov[ae]|electromagnetic\s+counterparts?)\b|喷流|激波|周星介质|同步辐射|射电|余辉|高能中微子|宇宙线)/iu,
};

function matchesDeterministicOffDomainRule(entry) {
  const cats = Array.isArray(entry?.categories) ? entry.categories : [];
  if (cats.includes("astro-ph.HE") || cats.length === 0) return false;
  const title = String(entry?.title || "");
  return DETERMINISTIC_SKIP_RULES.some(
    (rule) => cats.every((c) => c.startsWith(rule.categoryPrefix)) && rule.keywords.test(title)
  );
}

/**
 * Title-level non-goal check derived from NON_GOAL_RULES.
 * Checks only the title so astrophysical papers that mention LIV/BSM in passing
 * inside a discussion section are not falsely filtered out.
 *
 * @param {object} item
 * @returns {{ id: string, kind: string, reason: string } | null}
 */
export function classifyNonGoal(item) {
  const title = String(item?.title || "").trim();
  if (!title) return null;
  for (const rule of NON_GOAL_RULES) {
    if (rule.titlePattern.test(title)) {
      return { id: rule.id, kind: rule.kind, reason: rule.reason };
    }
  }
  return null;
}

/**
 * Deterministic classifier for the 「本方向」 badge.
 * Used in tests and as a fallback when a model omits `own_direction`.
 *
 * Scope:
 * - Cosmic ray acceleration, propagation, and composition
 * - High-energy neutrino sources (incl. AGN, point-source & stacking searches, methods/tools)
 * - Astrophysical radiation mechanisms (incl. jets, shocks, CSM radiative processes)
 * - Closely related multi-messenger counterparts
 *
 * @param {object} item
 * @returns {boolean}
 */
export function classifyOwnDirection(item) {
  if (!item || typeof item !== "object") return false;
  const priority = item.priority ?? item.analysis?.priority;
  if (priority === "skip") return false;
  if (classifyNonGoal(item)) return false;
  if (matchesDeterministicOffDomainRule(item)) return false;

  const analysisBody = item.analysis?.analysis || item.analysis || {};
  const cleanField = (val) =>
    typeof val === "string" &&
    !/^(?:unknown|not stated|not specified|未说明|未知)$/iu.test(val.trim())
      ? val
      : "";

  const text = [
    item.title || "",
    item.abstract || "",
    cleanField(analysisBody.problem),
    cleanField(analysisBody.method),
    cleanField(analysisBody.result),
    cleanField(analysisBody.reason),
    cleanField(analysisBody.research_progress),
  ]
    .filter(Boolean)
    .join(" ");

  if (!text.trim()) return false;

  // 1. Cosmic ray acceleration, propagation, and composition
  const isCosmicRay =
    OWN_DIRECTION_PATTERNS.cosmicRaysSubject.test(text) &&
    OWN_DIRECTION_PATTERNS.cosmicRaysPhysics.test(text) &&
    !OWN_DIRECTION_PATTERNS.cosmicRaysArtifact.test(text);
  if (isCosmicRay) return true;

  // 2. High-energy neutrino sources & methods/tools
  const isHeNeutrino =
    OWN_DIRECTION_PATTERNS.neutrinoHighEnergy.test(text) ||
    (OWN_DIRECTION_PATTERNS.neutrinoSourceContext.test(text) &&
      OWN_DIRECTION_PATTERNS.neutrinoHeContext.test(text));
  if (isHeNeutrino) return true;

  // 3. Astrophysical radiation mechanisms (incl. jets, shocks, CSM)
  const isRadiationMechanism =
    (OWN_DIRECTION_PATTERNS.radiationMechanism.test(text) &&
      OWN_DIRECTION_PATTERNS.radiationContext.test(text)) ||
    (OWN_DIRECTION_PATTERNS.jetShockCsm.test(text) &&
      OWN_DIRECTION_PATTERNS.radiativeOutcome.test(text));
  if (isRadiationMechanism) return true;

  // 4. Closely related multi-messenger counterparts
  const isMultimessengerCounterpart =
    OWN_DIRECTION_PATTERNS.multimessengerMarker.test(text) &&
    OWN_DIRECTION_PATTERNS.multimessengerProcess.test(text);
  if (isMultimessengerCounterpart) return true;

  return false;
}

/**
 * Resolve `own_direction` from model output with skip-guard and deterministic fallback.
 *
 * @param {object} parsed
 * @param {object|null} [fallbackInput=null]
 * @returns {boolean}
 */
export function resolveOwnDirection(parsed, fallbackInput = null) {
  if (parsed?.priority === "skip") return false;
  if (classifyNonGoal(fallbackInput || parsed)) return false;
  if (typeof parsed?.own_direction === "boolean") return parsed.own_direction;
  return classifyOwnDirection(fallbackInput || parsed);
}

/**
 * Single pure admission gate for triage and body-reading verdicts.
 * Enforces primary_question_kind boundaries before research-utility grading.
 *
 * @param {object} parsed
 * @param {object} [options]
 * @param {object|null} [options.entry=null]
 * @param {"abstract"|"body"} [options.stage="body"]
 * @param {boolean} [options.bodyGatePassed=false]
 * @returns {{ priority: "must_read"|"worth_knowing"|"skip", own_direction: boolean, primary_question_kind: string, must_read_candidate: boolean, non_goal_rule_id: string|null }}
 */
export function evaluateScreeningPolicy(
  parsed,
  { entry = null, stage = "body", bodyGatePassed = false } = {}
) {
  const subject = entry || parsed;
  const nonGoalMatch = classifyNonGoal(subject);
  const rawKind =
    typeof parsed?.primary_question_kind === "string" ? parsed.primary_question_kind.trim() : "";

  let primary_question_kind;
  if (nonGoalMatch) {
    primary_question_kind = nonGoalMatch.kind;
  } else if (PRIMARY_QUESTION_KINDS.includes(rawKind)) {
    primary_question_kind = rawKind;
  } else if (parsed?.priority === "skip") {
    primary_question_kind = "off_domain";
  } else {
    primary_question_kind = "astrophysical_core";
  }

  if (primary_question_kind === "non_goal_bsm_probe" || primary_question_kind === "off_domain") {
    return {
      priority: "skip",
      own_direction: false,
      primary_question_kind,
      must_read_candidate: false,
      non_goal_rule_id: nonGoalMatch?.id || null,
    };
  }

  if (primary_question_kind === "peripheral_he") {
    return {
      priority: parsed?.priority === "skip" ? "skip" : "worth_knowing",
      own_direction: false,
      primary_question_kind,
      must_read_candidate: false,
      non_goal_rule_id: null,
    };
  }

  // astrophysical_core: preserve user decision 1:A (both own_direction true and false
  // within HE_TRANSIENT_CORE_TEXT qualify for must_read once body evidence passes).
  const rawPriority = parsed?.priority;
  let priority = rawPriority;
  let must_read_candidate = rawPriority === "must_read" || parsed?.must_read_candidate === true;

  if (rawPriority === "skip") {
    return {
      priority: "skip",
      own_direction: false,
      primary_question_kind,
      must_read_candidate: false,
      non_goal_rule_id: null,
    };
  }

  if (stage === "abstract" && rawPriority === "must_read") {
    priority = "worth_knowing";
  } else if (stage === "body" && rawPriority === "must_read" && !bodyGatePassed) {
    priority = "worth_knowing";
    must_read_candidate = true;
  }

  const own_direction = resolveOwnDirection(
    {
      ...parsed,
      priority,
    },
    {
      ...(entry || {}),
      priority,
      analysis: parsed,
    }
  );

  return {
    priority,
    own_direction,
    primary_question_kind,
    must_read_candidate: stage === "abstract" ? must_read_candidate : false,
    non_goal_rule_id: null,
  };
}

import {
  normalizeStructuredScientificClaim,
  extractDisplayTitle,
  cleanLatexMathInTitle,
  splitOutsideMath,
} from "./scientific-claim-title.mjs";

export {
  extractDisplayTitle,
  cleanLatexMathInTitle,
  splitOutsideMath,
  normalizeStructuredScientificClaim,
  normalizeStructuredScientificClaim as normalizeStructuredClaim,
};

/**
 * Synthesize or retrieve the specific physical core explanation of a scientific figure
 * in the context of the paper (e.g., core physical evolution, astrophysical image, observational SED/light curve).
 *
 * @param {Object} figure
 * @param {string} [figure.physical_core]
 * @param {string} [figure.physicalCore]
 * @param {string} [figure.category]
 * @param {string} [figure.category_badge]
 * @param {string} [figure.caption]
 * @param {Object} [context]
 * @param {string} [context.title]
 * @param {string} [context.result]
 * @param {string} [context.problem]
 * @param {string[]} [context.assumptions]
 * @param {string[]} [context.limits]
 * @returns {string}
 */
export function deriveFigurePhysicalCore(figure, context = {}, options = {}) {
  if (!figure || typeof figure !== "object") return "";

  const explicit = (figure.physical_core || figure.physicalCore || "").trim();
  const badge = figure.category_badge || figure.categoryBadge || "";
  const rawCategory = figure.category || "";
  const caption = figure.caption || "";

  // Determine language:
  // If explicitly specified in options, use it.
  // Otherwise, if badge or explicit physical_core contains CJK, default to "zh".
  // Otherwise default to "en".
  let lang = typeof options === "string" ? options : options?.lang;
  if (!lang) {
    if (/[\u4e00-\u9fa5]/u.test(badge) || /[\u4e00-\u9fa5]/u.test(explicit)) {
      lang = "zh";
    } else {
      lang = "en";
    }
  }
  const isZh = lang === "zh";

  // 1. Explicit physical core annotation (from AI selector or review)
  if (explicit) {
    if (isZh) return explicit;
    // For English: if explicit has no CJK, use it directly!
    if (!/[\u4e00-\u9fa5]/u.test(explicit)) return explicit;
    // If explicit contains CJK and English was requested, derive English description below.
  }

  // 2. Resolve primary category: explicit category strictly takes precedence over badge and caption
  let primaryType = null;
  if (
    rawCategory === "fitting" ||
    rawCategory === "theoretical" ||
    rawCategory === "observational"
  ) {
    primaryType = rawCategory;
  } else if (/拟合|后验|残差|约束|fitting|posterior|residual|constraint/i.test(badge)) {
    primaryType = "fitting";
  } else if (
    /物理演化|模型示意|理论模型|几何结构|schematic|evolution|theoretical|geometry/i.test(badge)
  ) {
    primaryType = "theoretical";
  } else if (
    /观测|光变|能谱|图像|巡天|observational|light\s*curve|spectrum|sed|image/i.test(badge)
  ) {
    primaryType = "observational";
  } else {
    // Only infer from caption keywords when explicit category and badge are absent
    if (/\b(?:fitting|posterior|constraint|corner\s+plot|residuals?)\b/i.test(caption)) {
      primaryType = "fitting";
    } else if (
      /\b(?:light\s*curve|spectrum|spectra|sed|sky\s*map|flux|photometr|color-magnitude)\b/i.test(
        caption
      )
    ) {
      primaryType = "observational";
    } else if (
      /\b(?:schematic|geometry|evolution|mechanism|hydrodynamic|analytic\s+model)\b/i.test(caption)
    ) {
      primaryType = "theoretical";
    }
  }

  if (!primaryType) return "";

  // 3. Ground explanations strictly in the figure's concrete evidence (no unsupported paper-level claims)
  if (primaryType === "fitting") {
    return isZh
      ? "展示理论模型与实际观测数据的拟合对比及关键参数后验约束。"
      : "Comparison between theoretical models and observational data with posterior parameter constraints.";
  }

  if (primaryType === "theoretical") {
    return isZh
      ? "展示核心天体物理驱动机制、几何拓扑与理论演化模型架构。"
      : "Core astrophysical driving mechanism, geometry, and theoretical evolution model.";
  }

  if (primaryType === "observational") {
    // Discriminate observational evidence based on caption
    // Spatial / celestial localization (requires explicit sky/celestial cues, not mere statistical probability)
    if (
      /\b(?:sky\s*map|skymap|sky\s+localization|celestial|healpix|all-sky|mollweide)\b/i.test(
        caption
      ) ||
      /\b(?:right\s+ascension|declination|\bRA\b.*\bDec\b)\b/i.test(caption)
    ) {
      return isZh
        ? "展示暂现源空间天区概率分布与天体物理定位。"
        : "Spatial celestial probability distribution and astrophysical localization.";
    }

    // Temporal timing / Fourier power spectrum (PDS / QPO / oscillation frequency)
    if (
      /\b(?:power\s+spectrum|power\s+spectra|power\s+spectral\s+density|\bpds\b|periodogram|fourier\s+frequency|qpo|quasi-periodic)\b/i.test(
        caption
      )
    ) {
      return isZh
        ? "展示时域功率谱密度 (PDS) 与暂现源周期/准周期振荡 (QPO) 演化特征。"
        : "Power spectral density (PDS) and quasi-periodic oscillation (QPO) signatures.";
    }

    // Radiative energy spectrum / photon energy distribution / SED
    if (
      /\b(?:spectral\s+energy\s+distribution|\bsed\b|broadband\s+spectr\w*|energy\s+spectrum|energy\s+spectra|optical\s+spectr\w*|x-ray\s+spectr\w*|gamma-ray\s+spectr\w*|emission\s+line|absorption\s+line)\b/i.test(
        caption
      )
    ) {
      return isZh
        ? "展示天体物理辐射宽波段能谱 (SED) 与特征光谱结构。"
        : "Broadband spectral energy distribution (SED) and characteristic spectral structure.";
    }

    // Statistical distribution / sample population / histogram
    if (
      /\b(?:sample|population|distribution|histogram|scatter|correlation|fraction)\b/i.test(caption)
    ) {
      return isZh
        ? "展示观测样本的关键物理参量统计分布与总体特征对比。"
        : "Statistical distribution and comparative population properties of the sample.";
    }

    // Light curves / photometric evolution
    if (
      /\b(?:light\s*curve|photometr\w*|magnitude|flux\s+density|temporal\s+decay|outburst)\b/i.test(
        caption
      )
    ) {
      return isZh
        ? "展示暂现源多波段辐射光度与流量随时间演化行为。"
        : "Multi-wavelength photometric evolution and temporal light curves.";
    }

    // Spatial imaging / high-resolution morphology
    if (/\b(?:image|spatial|morphology|radio\s+map|slice|interferom\w*)\b/i.test(caption)) {
      return isZh
        ? "展示辐射源区的高分辨率成像形态与空间几何结构。"
        : "High-resolution morphology and spatial structure of the emission region.";
    }

    return isZh
      ? "展示天体物理观测数据与多波段暂现源探测特征。"
      : "Astrophysical observations and multi-wavelength transient signatures.";
  }

  return "";
}

/**
 * 6. Structured Executive Summary Parser
 *
 * Transforms dense paragraph weekly summaries into clear, structured components:
 * - lead: The core overarching causal/physical chain
 * - items: Array of domain breakdown bullet items ({ topic, body })
 * - boundary: Curation boundary, scope filtering, or concluding remarks
 */
export function parseStructuredExecutiveSummary(textInput) {
  if (!textInput) {
    return { lead: "", items: [], boundary: "" };
  }

  if (typeof textInput === "object" && !Array.isArray(textInput)) {
    return {
      lead: textInput.lead || "",
      items: Array.isArray(textInput.items) ? textInput.items : [],
      boundary: textInput.boundary || textInput.conclusion || "",
    };
  }

  const raw = String(textInput).trim();
  if (!raw) {
    return { lead: "", items: [], boundary: "" };
  }

  // Case 1: Markdown bullet list
  if (
    raw.includes("\n- ") ||
    raw.includes("\n* ") ||
    raw.startsWith("- ") ||
    raw.startsWith("* ")
  ) {
    const lines = raw.split("\n");
    let lead = "";
    const items = [];
    let boundary = "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith("> ") || trimmed.includes("筛选边界")) {
        boundary += (boundary ? " " : "") + trimmed.replace(/^>\s*/, "");
      } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
        const itemText = trimmed.replace(/^[-*]\s*/, "");
        const match = itemText.match(/^\*\*([^*]+)\*\*[：:]\s*(.+)$/);
        if (match) {
          items.push({ topic: match[1].trim(), body: match[2].trim() });
        } else {
          items.push({ topic: "核心要点", body: itemText.trim() });
        }
      } else if (!items.length) {
        lead += (lead ? " " : "") + trimmed;
      } else {
        boundary += (boundary ? " " : "") + trimmed;
      }
    }
    return { lead, items, boundary };
  }

  // Case 2: Parse paragraph text into structured sections
  let lead = "";
  let remainder = raw;

  // First sentence is the lead
  const leadMatch = remainder.match(/^([^。！？\n]+[。！？])/);
  if (leadMatch) {
    lead = leadMatch[1].trim();
    remainder = remainder.slice(leadMatch[0].length).trim();
  }

  // Last sentence if it discusses screening/curation/boundary
  let boundary = "";
  const lastMatch = remainder.match(
    /([^。！？\n]*(?:筛选|推荐|主线|未入选|不作为|整体上)[^。！？\n]*[。！？]?)$/
  );
  if (lastMatch) {
    boundary = lastMatch[1].trim();
    remainder = remainder.slice(0, remainder.length - lastMatch[0].length).trim();
  }

  // Split remainder into sentences (by semicolon or period followed by domain start)
  const sentences = remainder
    .split(/(?<=[；;。！？\n])\s*/g)
    .map((s) => s.trim().replace(/[；;]$/, "。"))
    .filter(Boolean);

  const items = [];
  for (const sentence of sentences) {
    let topic = "";
    let body = sentence;

    if (/FRB|快速射电暴/i.test(sentence)) {
      topic = "⚡ 快速射电暴 (FRB)";
    } else if (/超新星|SN|CSM/i.test(sentence)) {
      topic = "💥 超新星与周星介质 (SNe & CSM)";
    } else if (/GRB|伽马暴|引力波|多信使|短暴/i.test(sentence)) {
      topic = "🔭 伽马暴与多信使 (GRBs & GW)";
    } else if (/千新星|TDE|脉冲星|致密星|磁星/i.test(sentence)) {
      topic = "🌟 致密天体爆发与观测支撑";
    } else {
      topic = "📌 前沿突破与理论进展";
    }

    items.push({ topic, body });
  }

  return { lead, items, boundary };
}

/**
 * Utilities for formatting arXiv announcement dates and times in Beijing Time (Asia/Shanghai, UTC+8).
 *
 * arXiv releases new announcements at 20:00 US Eastern Time (America/New_York) on Sun-Thu.
 * In Beijing Time (UTC+8), this corresponds to 08:00 (EDT) or 09:00 (EST) the NEXT calendar day (Mon-Fri).
 */
export function formatAnnouncementInBeijing(usDateStr, usWeekday) {
  if (!usDateStr || typeof usDateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(usDateStr)) {
    return {
      beijingDate: usDateStr || "",
      shortDate: usDateStr?.slice(5) || "",
      chineseWeekday: "周一",
      displayLabel: usDateStr || "",
      batchKicker: "监测批次",
      usDate: usDateStr || "",
      usWeekday: usWeekday || "",
    };
  }

  const [year, month, day] = usDateStr.split("-").map(Number);
  // Estimate UTC for 20:00 in America/New_York on usDateStr
  // At 20:00 EDT, UTC is 00:00 next day (UTC-4)
  // At 20:00 EST, UTC is 01:00 next day (UTC-5)
  const candidateUtc = new Date(Date.UTC(year, month - 1, day + 1, 0, 0, 0));
  const nyFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    hourCycle: "h23",
  });
  const nyHour = Number(nyFmt.format(candidateUtc));
  const announcementUtc =
    nyHour === 20 ? candidateUtc : new Date(Date.UTC(year, month - 1, day + 1, 1, 0, 0));

  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(announcementUtc);

  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const beijingDate = `${p.year}-${p.month}-${p.day}`;
  const shortDate = `${p.month}-${p.day}`;

  const weekdayMap = {
    周日: "周日",
    周一: "周一",
    周二: "周二",
    周三: "周三",
    周四: "周四",
    周五: "周五",
    周六: "周六",
    Sun: "周日",
    Mon: "周一",
    Tue: "周二",
    Wed: "周三",
    Thu: "周四",
    Fri: "周五",
    Sat: "周六",
  };
  const englishWeekdayMap = {
    周日: "Sun",
    周一: "Mon",
    周二: "Tue",
    周三: "Wed",
    周四: "Thu",
    周五: "Fri",
    周六: "Sat",
    Sun: "Sun",
    Mon: "Mon",
    Tue: "Tue",
    Wed: "Wed",
    Thu: "Thu",
    Fri: "Fri",
    Sat: "Sat",
  };
  const rawWk = p.weekday || "";
  const chineseWeekday = rawWk.startsWith("周") ? rawWk : weekdayMap[rawWk] || `周${rawWk}`;
  const englishWeekday = englishWeekdayMap[rawWk] || rawWk;

  return {
    beijingDate,
    shortDate,
    chineseWeekday,
    englishWeekday,
    displayLabel: `${beijingDate} (${chineseWeekday})`,
    batchKicker: `${chineseWeekday}监测批次 · 截稿于 02:00`,
    usDate: usDateStr,
    usWeekday: usWeekday || "",
  };
}

/**
 * Format a Date or timestamp as Beijing Time string (YYYY-MM-DD HH:mm:ss, Asia/Shanghai, UTC+8).
 *
 * @param {Date|string|number} [date=new Date()]
 * @returns {string} e.g. "2026/10/10 02:00:00"
 */
export function formatBeijingTimestamp(date = new Date()) {
  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

/**
 * Get the Beijing Date string (YYYY-MM-DD, Asia/Shanghai, UTC+8) for any given timestamp.
 *
 * @param {Date|string|number} [date=new Date()]
 * @returns {string} e.g. "2026-10-10"
 */
export function getBeijingDateString(date = new Date()) {
  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * Calculate the ISO week identifier (e.g. "2026-W41") for a given date in Beijing Time (Asia/Shanghai, UTC+8).
 *
 * @param {Date|string|number} [dateInput=new Date()]
 * @returns {string} weekId
 */
export function getBeijingWeekId(dateInput = new Date()) {
  const d =
    typeof dateInput === "string" || typeof dateInput === "number"
      ? new Date(dateInput)
      : new Date(dateInput.getTime());

  const beijingStr = getBeijingDateString(d);
  const [year, month, day] = beijingStr.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1, day));
  const dayNr = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setUTCMonth(0, 1);
  if (target.getUTCDay() !== 4) {
    target.setUTCMonth(0, 1 + ((4 - target.getUTCDay() + 7) % 7));
  }
  const weekNumber = 1 + Math.ceil((firstThursday - target) / 604800000);
  return `${target.getUTCFullYear()}-W${String(weekNumber).padStart(2, "0")}`;
}

/**
 * Calculate the previous academic week ID (prior week in Beijing Time, e.g. for Monday 08:00 group broadcasts).
 *
 * @param {Date|string|number} [dateInput=new Date()]
 * @returns {string} weekId
 */
export function getPreviousAcademicWeekId(dateInput = new Date()) {
  const d =
    typeof dateInput === "string" || typeof dateInput === "number"
      ? new Date(dateInput)
      : new Date(dateInput.getTime());
  const lastWeekTime = d.getTime() - 7 * 86400000;
  return getBeijingWeekId(new Date(lastWeekTime));
}

/**
 * Calculate academic natural week bounds for an ISO week ID (e.g. "2026-W41").
 *
 * Natural calendar bounds: Monday to Sunday.
 * Academic announcement batches: [Sunday_prior, Monday, Tuesday, Wednesday, Thursday] (US Eastern announcement dates).
 *
 * @param {string} weekId
 */
export function getNaturalWeekBounds(weekId) {
  const [yearStr, weekStr] = weekId.split("-W");
  const year = parseInt(yearStr, 10);
  const week = parseInt(weekStr, 10);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const day = (jan4.getUTCDay() + 6) % 7;
  const mondayWeek1 = new Date(jan4.valueOf() - day * 86400000);
  const mondayTarget = new Date(mondayWeek1.valueOf() + (week - 1) * 7 * 86400000);

  const announcementDates = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(mondayTarget.valueOf() + i * 86400000);
    announcementDates.push(d.toISOString().slice(0, 10));
  }
  const sunday = announcementDates.at(-1);
  const sundayPrior = new Date(mondayTarget.valueOf() - 86400000).toISOString().slice(0, 10);
  const academicAnnouncementDates = [
    sundayPrior,
    announcementDates[0],
    announcementDates[1],
    announcementDates[2],
    announcementDates[3],
  ];
  return {
    monday: announcementDates[0],
    sunday,
    announcementDates,
    academicAnnouncementDates,
    dateRange: `${announcementDates[0]} ~ ${sunday}`,
  };
}

/**
 * Format ISO week ID (e.g. "2026-W42") into natural language Chinese.
 *
 * @param {string} weekId - e.g. "2026-W42" or "2026-W05"
 * @param {Object} [options]
 * @param {boolean} [options.withCode=false] - Whether to include the code e.g. " (2026-W42)"
 * @returns {string} e.g. "2026 年第 42 周" or "2026 年第 42 周 (2026-W42)"
 */
export function formatWeekIdZh(weekId, { withCode = true } = {}) {
  if (!weekId) return "";
  const match = String(weekId).match(/^(\d{4})-W(\d{1,2})$/i);
  if (!match) return String(weekId);
  const year = match[1];
  const weekNum = parseInt(match[2], 10);
  const zh = `${year} 年第 ${weekNum} 周`;
  return withCode ? `${zh} (${match[1]}-W${match[2]})` : zh;
}

/**
 * Format ISO week ID (e.g. "2026-W42") into natural English.
 *
 * @param {string} weekId
 * @returns {string} e.g. "Week 42, 2026"
 */
export function formatWeekIdEn(weekId) {
  if (!weekId) return "";
  const match = String(weekId).match(/^(\d{4})-W(\d{1,2})$/i);
  if (!match) return String(weekId);
  return `Week ${parseInt(match[2], 10)}, ${match[1]}`;
}

export const DEFAULT_CANONICAL_HOST = "10.131.43.83";
export const DEFAULT_CANONICAL_PORT = "4321";
export const DEFAULT_WEBSITE_BASE = `http://${DEFAULT_CANONICAL_HOST}:${DEFAULT_CANONICAL_PORT}`;
export const DEFAULT_PUBLIC_SITE_URL = "https://astro-lineage.pages.dev";

/**
 * Sanitize website base URL to strip localhost / 127.0.0.1 and trailing slashes.
 * Replaces localhost or loopback addresses with the canonical host.
 *
 * @param {string} [url]
 * @returns {string}
 */
export function sanitizeWebsiteBase(url) {
  if (!url) return DEFAULT_WEBSITE_BASE;
  return String(url)
    .replace("localhost", DEFAULT_CANONICAL_HOST)
    .replace("127.0.0.1", DEFAULT_CANONICAL_HOST)
    .replace(/\/+$/u, "");
}

/**
 * Get default sanitized website base from environment variables or canonical fallback.
 *
 * @returns {string}
 */
export function getDefaultWebsiteBase() {
  const envUrl =
    typeof process !== "undefined" && process?.env
      ? process.env.PUBLIC_SITE_URL || process.env.SITE_BASE_URL || process.env.ASTRO_SITE_URL
      : undefined;
  return sanitizeWebsiteBase(envUrl || DEFAULT_PUBLIC_SITE_URL);
}

/**
 * Get default sanitized local website base (intranet / LAN direct connect).
 *
 * @returns {string}
 */
export function getDefaultLocalWebsiteBase() {
  const envUrl =
    typeof process !== "undefined" && process?.env ? process.env.LOCAL_SITE_URL : undefined;
  return sanitizeWebsiteBase(envUrl || DEFAULT_WEBSITE_BASE);
}

/**
 * Resolve public and local website bases with option override support.
 *
 * @param {{ websiteBase?: string, localWebsiteBase?: string }} [options]
 * @returns {{ publicBase: string, localBase: string }}
 */
export function resolveWebsiteUrls(options = {}) {
  const publicBase = options.websiteBase
    ? sanitizeWebsiteBase(options.websiteBase)
    : getDefaultWebsiteBase();
  const localBase = options.localWebsiteBase
    ? sanitizeWebsiteBase(options.localWebsiteBase)
    : getDefaultLocalWebsiteBase();
  return { publicBase, localBase };
}

/**
 * Canonical bibliographic provider default ('scix').
 */
export const CANONICAL_BIBLIOGRAPHIC_PROVIDER = "scix";

/**
 * Get active bibliographic provider default.
 * Respects process.env.BIBLIOGRAPHIC_PROVIDER if set to a valid provider ('scix' | 'ads').
 *
 * @returns {'scix' | 'ads'}
 */
export function getDefaultBibliographicProvider() {
  const envProvider =
    typeof process !== "undefined" && process?.env?.BIBLIOGRAPHIC_PROVIDER?.trim()?.toLowerCase();
  if (envProvider === "ads" || envProvider === "scix") {
    return envProvider;
  }
  return CANONICAL_BIBLIOGRAPHIC_PROVIDER;
}

/**
 * Default bibliographic provider constant for backwards compatibility.
 * Supports 'scix' (NASA Science Explorer) and 'ads' (NASA ADS legacy).
 */
export const DEFAULT_BIBLIOGRAPHIC_PROVIDER = CANONICAL_BIBLIOGRAPHIC_PROVIDER;

/**
 * Default labels for bibliographic providers.
 */
export const BIBLIOGRAPHIC_PROVIDER_LABELS = {
  scix: "SciX (ADS)",
  ads: "NASA ADS",
};

/**
 * Resolve SciX forceMode from discipline context or category.
 *
 * @param {string | { category?: string, primary_category?: string, tags?: string[] }} [discipline]
 * @returns {string}
 */
export function resolveBibliographicDisciplineMode(discipline) {
  if (!discipline) return "astrophysics";
  if (typeof discipline === "string") {
    const d = discipline.toLowerCase().trim();
    if (d.startsWith("astro-ph.ep") || d === "planetary" || d === "earth") return "planetary";
    if (d.startsWith("physics.geo-ph") || d === "heliophysics") return "heliophysics";
    if (d.startsWith("physics.bio-ph") || d.startsWith("q-bio") || d === "biological")
      return "biological";
    return "astrophysics";
  }
  const cat = discipline.primary_category || discipline.category || "";
  return resolveBibliographicDisciplineMode(cat);
}

/**
 * Generate canonical external bibliographic URL for a paper.
 *
 * @param {string} arxivId - Normalized or raw arXiv ID (e.g. "2610.12345" or "arXiv:2610.12345v1")
 * @param {{ provider?: 'scix' | 'ads', forceMode?: string | null, discipline?: string | { category?: string, primary_category?: string, tags?: string[] } }} [options]
 * @returns {string}
 */
export function getBibliographicUrl(arxivId, options = {}) {
  if (!arxivId || typeof arxivId !== "string") return "";
  const cleanedId = arxivId.replace(/^arXiv:/i, "").trim();
  if (!cleanedId) return "";

  const provider = options.provider || getDefaultBibliographicProvider();
  const forceMode =
    options.forceMode !== undefined
      ? options.forceMode
      : provider === "scix"
        ? resolveBibliographicDisciplineMode(options.discipline)
        : null;

  if (provider === "ads") {
    return `https://ui.adsabs.harvard.edu/abs/arXiv:${cleanedId}`;
  }

  const baseUrl = `https://scixplorer.org/abs/arXiv:${cleanedId}`;
  if (forceMode) {
    return `${baseUrl}?forceMode=${encodeURIComponent(forceMode)}`;
  }
  return baseUrl;
}

/**
 * Get display label for external bibliographic provider link.
 *
 * @param {{ provider?: 'scix' | 'ads', short?: boolean }} [options]
 * @returns {string}
 */
export function getBibliographicSourceName(options = {}) {
  const provider = options.provider || getDefaultBibliographicProvider();
  if (options.short) {
    return provider === "scix" ? "SciX" : "ADS";
  }
  return BIBLIOGRAPHIC_PROVIDER_LABELS[provider] || "SciX (ADS)";
}

/**
 * Format paper author list for display, truncating after max authors with "et al." or " 等".
 *
 * @param {string[]} authors
 * @param {{ isLegacy?: boolean, max?: number }} [options]
 * @returns {string}
 */
export function formatAuthorList(authors, { isLegacy = false, max = 3 } = {}) {
  if (!authors || authors.length === 0) return "Not recorded";
  const authorNames = authors
    .map((a) => (typeof a === "string" ? a : a?.display_name || a?.name || String(a)))
    .filter(Boolean);
  if (authorNames.length === 0) return "Not recorded";
  const suffix = isLegacy ? " 等" : " et al.";
  return authorNames.length > max
    ? `${authorNames.slice(0, max).join(", ")}${suffix}`
    : authorNames.join(", ");
}

/**
 * Group weekly top picks by thematic cluster so readers can study related papers together.
 * Preserves thematic order from `weeklyData.themes` / `weeklyData.thematic_highlights` when available,
 * and falls back to keyword/category clustering for unmatched picks.
 *
 * @param {Array<Object>} picks
 * @param {Object} [weeklyData]
 * @returns {Array<{ theme: string, description: string, picks: Array<Object> }>}
 */
export function groupPicksByTheme(picks, weeklyData = {}) {
  if (!Array.isArray(picks) || picks.length === 0) return [];

  const groups = [];
  const assignedIds = new Set();

  const normalizeArxivId = (id) =>
    String(id || "")
      .replace(/^arXiv:/i, "")
      .replace(/v\d+$/i, "")
      .trim();

  const rawThemes =
    Array.isArray(weeklyData?.themes) && weeklyData.themes.length > 0
      ? weeklyData.themes
      : Array.isArray(weeklyData?.thematic_highlights)
        ? weeklyData.thematic_highlights
        : [];

  for (const t of rawThemes) {
    const themeName = (t.theme || t.theme_name || t.title || "").trim();
    if (!themeName) continue;
    const rawIds = Array.isArray(t.key_papers)
      ? t.key_papers
      : Array.isArray(t.paper_ids)
        ? t.paper_ids
        : [];
    const keyPaperIds = new Set(rawIds.map(normalizeArxivId));
    const matched = picks.filter((p) => {
      const pid = normalizeArxivId(p.arxiv_id);
      if (!pid || assignedIds.has(pid)) return false;
      return keyPaperIds.has(pid);
    });
    if (matched.length > 0) {
      for (const m of matched) {
        assignedIds.add(normalizeArxivId(m.arxiv_id));
      }
      groups.push({
        theme: themeName,
        description: (t.description || t.summary || "").trim(),
        picks: matched,
      });
    }
  }

  // Any remaining picks not explicitly linked in themes.key_papers:
  const remaining = picks.filter((p) => !assignedIds.has(normalizeArxivId(p.arxiv_id)));

  if (remaining.length > 0) {
    // Try matching remaining picks to existing groups by keyword overlap or category
    const stillUnassigned = [];
    for (const p of remaining) {
      const text =
        `${p.title || ""} ${(p.keywords || []).join(" ")} ${p.key_insight || ""}`.toLowerCase();
      let bestGroup = null;
      for (const g of groups) {
        const themeTokens = g.theme
          .toLowerCase()
          .split(/[\s、，,/\-—()（）]+/)
          .filter((tok) => tok.length >= 2);
        if (themeTokens.some((tok) => text.includes(tok))) {
          bestGroup = g;
          break;
        }
      }
      if (bestGroup) {
        bestGroup.picks.push(p);
      } else {
        stillUnassigned.push(p);
      }
    }

    if (stillUnassigned.length > 0) {
      if (groups.length === 0) {
        // Group by primary category or first keyword when no themes metadata exists
        const byCat = new Map();
        for (const p of stillUnassigned) {
          const cat = p.categories?.[0] || p.keywords?.[0] || "General Highlights";
          if (!byCat.has(cat)) byCat.set(cat, []);
          byCat.get(cat).push(p);
        }
        for (const [cat, items] of byCat.entries()) {
          groups.push({
            theme: cat,
            description: "",
            picks: items,
          });
        }
      } else {
        groups.push({
          theme: "Cross-Disciplinary & Extended Highlights",
          description: "",
          picks: stillUnassigned,
        });
      }
    }
  }

  return groups;
}

/**
 * Format system operation, crawl, or build timestamp into Beijing Time (Asia/Shanghai, UTC+8).
 *
 * @param {string|Date|number|null|undefined} input - Timestamp input
 * @param {Object} [options]
 * @param {boolean} [options.dateOnly=false] - When true, outputs YYYY-MM-DD only
 * @param {boolean} [options.includeSeconds=false] - When true, outputs YYYY-MM-DD HH:mm:ss (UTC+8)
 * @returns {string} Formatted Beijing Time string
 */
export function formatSystemTime(input, options = {}) {
  if (!input) return "";
  let date;
  if (input instanceof Date) {
    date = input;
  } else if (typeof input === "number") {
    date = new Date(input);
  } else if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return "";
    date = new Date(trimmed);
    if (isNaN(date.getTime())) {
      return trimmed;
    }
  } else {
    return String(input);
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  if (options.dateOnly) {
    return `${p.year}-${p.month}-${p.day}`;
  }
  if (options.includeSeconds) {
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} (UTC+8)`;
  }
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} (UTC+8)`;
}

/**
 * Format astronomical scientific epochs (T0, merger time, MJD, relative timing)
 * preserving native UTC, MJD, and rest-frame scales WITHOUT time-zone shifting to UTC+8.
 *
 * @param {string|number|Object|null|undefined} input - Scientific epoch description
 * @returns {string} Unshifted scientific epoch representation
 */
export function formatScientificEpoch(input) {
  if (!input) return "";
  if (typeof input === "number") {
    if (input > 30000 && input < 90000) {
      return `MJD ${input}`;
    }
    return `${input}`;
  }
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return "";
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/i.test(trimmed)) {
      return trimmed.replace("T", " ").replace("Z", " UTC");
    }
    return trimmed;
  }
  if (typeof input === "object") {
    const parts = [];
    if (input.label) {
      parts.push(input.label);
    }
    if (input.utc) {
      const utcStr =
        typeof input.utc === "string"
          ? input.utc.endsWith("Z")
            ? input.utc.replace("T", " ").replace("Z", " UTC")
            : `${input.utc} UTC`
          : String(input.utc);
      parts.push(utcStr);
    }
    if (input.mjd !== undefined && input.mjd !== null) {
      parts.push(`MJD ${input.mjd}`);
    }
    if (input.relativeSeconds !== undefined && input.relativeSeconds !== null) {
      const sign = input.relativeSeconds >= 0 ? "+" : "";
      const ref = input.reference ? ` post-${input.reference}` : " s";
      parts.push(`${sign}${input.relativeSeconds} s${ref.startsWith(" post-") ? ref : ""}`);
    }
    if (parts.length > 0) {
      return parts.join(" · ");
    }
  }
  return String(input);
}

/**
 * Format a canonical BibTeX entry for a given work and preferred version.
 *
 * @param {Object} work - Canonical work record
 * @param {Object} version - Preferred version record
 * @returns {string} Standard BibTeX string
 */
export function formatWorkBibTeX(work, version) {
  if (!version) return "";
  const firstAuthorRaw =
    version.authors?.[0]?.family_name || version.authors?.[0]?.display_name || "work";
  const authorMatch = firstAuthorRaw.match(/([a-zA-Z]+)(?:,\s*[A-Z]|\s*$)/u);
  const firstAuthorToken = (authorMatch ? authorMatch[1] : firstAuthorRaw)
    .toLowerCase()
    .replace(/[^a-z0-9]/gi, "");
  const year = version.release_date?.value?.slice(0, 4) || "nodate";
  const citeKey = `${firstAuthorToken || "work"}${year}`;

  const authorsStr = (version.authors || [])
    .map((a) => a.display_name || "")
    .filter(Boolean)
    .join(" and ");

  const lines = [
    `@article{${citeKey},`,
    `  title = {${version.title || ""}},`,
    `  author = {${authorsStr}},`,
    `  year = {${year}},`,
  ];

  if (version.journal?.name) {
    lines.push(`  journal = {${version.journal.name}},`);
    if (version.journal.volume) lines.push(`  volume = {${version.journal.volume}},`);
    if (version.journal.first_page) lines.push(`  pages = {${version.journal.first_page}},`);
  } else if (version.arxiv_id) {
    lines.push(`  journal = {arXiv preprint arXiv:${version.arxiv_id}},`);
    lines.push(`  eprint = {${version.arxiv_id}},`);
    lines.push(`  archivePrefix = {arXiv},`);
  }

  if (version.doi) {
    lines.push(`  doi = {${version.doi}},`);
  }

  lines.push("}");
  return lines.join("\n");
}

/**
 * Detect whether a work's scientific claims or assumptions are contested by downstream or connected works.
 *
 * @param {string} workId - Canonical work ID
 * @param {Array<Object>} scientificEdges - Scientific edges connected to the work
 * @returns {{ isContested: boolean, contestedCount: number, contestedEdges: Array<Object> }}
 */
export function detectContestedClaims(workId, scientificEdges = []) {
  if (!Array.isArray(scientificEdges) || scientificEdges.length === 0) {
    return { isContested: false, contestedCount: 0, contestedEdges: [] };
  }

  const contestedEdges = scientificEdges.filter((edge) => {
    if (!edge) return false;
    if (edge.disposition === "contested") return true;
    if (
      edge.relation === "challenges" ||
      edge.relation === "corrects" ||
      edge.relation === "replaces_assumption"
    ) {
      return true;
    }
    return false;
  });

  return {
    isContested: contestedEdges.length > 0,
    contestedCount: contestedEdges.length,
    contestedEdges,
  };
}

/**
 * Return default reporting and physical notation conventions for high-energy astrophysics.
 *
 * @returns {string} LaTeX-formatted conventions string
 */
export function getHighEnergyConventions() {
  return "Flux decay: $F_\\nu \\propto t^{-\\alpha}\\nu^{-\\beta}$ · $\\Gamma$ denotes bulk Lorentz factor · Errors reported at 90% CL ($\\Delta\\chi^2 = 2.71$) unless specified · Flat $\\Lambda\\mathrm{CDM}$ ($H_0 = 67.4\\ \\mathrm{km\\ s^{-1}\\ Mpc^{-1}}, \\Omega_m = 0.315$)";
}

/**
 * Pure projection deriving a topological DAG representation with branching parallel stages
 * and epistemic roles from a canonical physical_account object.
 *
 * @param {Object} physicalAccount - Account containing stages and links
 * @returns {{ levels: Array<Object>, links: Array<Object>, totalStages: number, hasBranches: boolean }}
 */
export function projectMechanismDAG(physicalAccount) {
  if (
    !physicalAccount ||
    !Array.isArray(physicalAccount.stages) ||
    physicalAccount.stages.length === 0
  ) {
    return { levels: [], links: [], totalStages: 0, hasBranches: false };
  }

  const rawStages = physicalAccount.stages;
  const rawLinks = Array.isArray(physicalAccount.links) ? physicalAccount.links : [];

  // Build node map
  const nodeMap = new Map();
  for (const stage of rawStages) {
    if (!stage || !stage.id) continue;
    nodeMap.set(stage.id, {
      ...stage,
      incomingLinks: [],
      outgoingLinks: [],
    });
  }

  // Populate links
  const validLinks = [];
  for (const link of rawLinks) {
    if (!link || !link.source_stage_id || !link.target_stage_id) continue;
    const sourceNode = nodeMap.get(link.source_stage_id);
    const targetNode = nodeMap.get(link.target_stage_id);
    if (sourceNode && targetNode) {
      sourceNode.outgoingLinks.push(link);
      targetNode.incomingLinks.push(link);
      validLinks.push(link);
    }
  }

  // Compute in-degrees and assign default epistemic roles
  const inDegreeMap = new Map();
  for (const [id, node] of nodeMap.entries()) {
    const inDegree = node.incomingLinks.length;
    inDegreeMap.set(id, inDegree);

    if (!node.role) {
      const labelLower = (node.label || "").toLowerCase();
      const isAdoptedKeyword = [
        "reservoir",
        "ambient",
        "density",
        "progenitor",
        "initial",
        "baseline",
      ].some((kw) => labelLower.includes(kw));
      node.role = inDegree === 0 || isAdoptedKeyword ? "adopted" : "proposed";
    }
  }

  // Topological leveling via queue
  const levelAssignment = new Map();
  const queue = [];
  for (const [id, deg] of inDegreeMap.entries()) {
    if (deg === 0) {
      levelAssignment.set(id, 0);
      queue.push(id);
    }
  }

  // Fallback if all nodes are cyclic
  if (queue.length === 0) {
    for (const id of nodeMap.keys()) {
      levelAssignment.set(id, 0);
      queue.push(id);
    }
  }

  const currentDegrees = new Map(inDegreeMap);
  while (queue.length > 0) {
    const currId = queue.shift();
    const currLevel = levelAssignment.get(currId) || 0;
    const currNode = nodeMap.get(currId);

    for (const link of currNode.outgoingLinks) {
      const targetId = link.target_stage_id;
      const prevLevel = levelAssignment.get(targetId) || 0;
      levelAssignment.set(targetId, Math.max(prevLevel, currLevel + 1));

      const remainingDeg = (currentDegrees.get(targetId) || 1) - 1;
      currentDegrees.set(targetId, remainingDeg);
      if (remainingDeg === 0) {
        queue.push(targetId);
      }
    }
  }

  // Handle any disconnected or cyclic nodes not assigned
  let maxAssignedLevel = 0;
  for (const lvl of levelAssignment.values()) {
    if (lvl > maxAssignedLevel) maxAssignedLevel = lvl;
  }
  for (const id of nodeMap.keys()) {
    if (!levelAssignment.has(id)) {
      levelAssignment.set(id, maxAssignedLevel + 1);
    }
  }

  // Group into levels
  const levelBuckets = new Map();
  for (const [id, node] of nodeMap.entries()) {
    const lvl = levelAssignment.get(id) || 0;
    if (!levelBuckets.has(lvl)) {
      levelBuckets.set(lvl, []);
    }
    levelBuckets.get(lvl).push(node);
  }

  const sortedLevels = Array.from(levelBuckets.keys()).sort((a, b) => a - b);
  const levels = sortedLevels.map((lvlIndex) => {
    const stagesInLevel = levelBuckets.get(lvlIndex) || [];
    let title = `Stage Level ${lvlIndex + 1}`;
    if (lvlIndex === 0) {
      title = "Initial Physical Setup";
    } else if (lvlIndex === sortedLevels.length - 1) {
      title = "Terminal Radiation & Dissipation";
    } else {
      title = stagesInLevel.length > 1 ? "Parallel Dynamic Branches" : "Propagation & Interaction";
    }

    return {
      level: lvlIndex,
      title,
      stages: stagesInLevel,
    };
  });

  const hasBranches = levels.some((lvl) => lvl.stages.length > 1);

  return {
    levels,
    links: validLinks,
    totalStages: nodeMap.size,
    hasBranches,
  };
}

/**
 * Format a version-pinned locator string (e.g. "arXiv:2305.12345v2 §3.2, Eq. 14").
 *
 * @param {Object} [locator]
 * @param {string} [locator.type]
 * @param {string|number} [locator.section]
 * @param {string|number} [locator.equation]
 * @param {string|number} [locator.table]
 * @param {string|number} [locator.figure]
 * @param {string|number} [locator.paragraph]
 * @param {string|number} [locator.page]
 * @param {Object} [version]
 * @param {string} [version.arxiv_id]
 * @param {string|number} [version.arxiv_revision]
 * @returns {string}
 */
export function formatVersionPinnedLocator(locator, version = null) {
  if (!locator || typeof locator !== "object") {
    return "Locator unavailable";
  }

  const parts = [];

  if (locator.section !== undefined && locator.section !== null) {
    parts.push(`§${locator.section}`);
  }
  if (locator.equation !== undefined && locator.equation !== null) {
    parts.push(`Eq. ${locator.equation}`);
  }
  if (locator.table !== undefined && locator.table !== null) {
    parts.push(`Table ${locator.table}`);
  }
  if (locator.figure !== undefined && locator.figure !== null) {
    parts.push(`Fig. ${locator.figure}`);
  }
  if (locator.page !== undefined && locator.page !== null) {
    parts.push(`p. ${locator.page}`);
  }
  if (locator.paragraph !== undefined && locator.paragraph !== null) {
    parts.push(`para. ${locator.paragraph}`);
  }

  const locatorStr =
    parts.length > 0 ? parts.join(", ") : locator.type ? String(locator.type) : "Document";

  if (version && typeof version === "object") {
    if (version.arxiv_id) {
      const rev = version.arxiv_revision ? `v${version.arxiv_revision}` : "";
      return `arXiv:${version.arxiv_id}${rev} ${locatorStr}`.trim();
    }
  }

  return locatorStr;
}

/**
 * Partition scientific connections into upstream foundations and downstream tests with polarity.
 *
 * @param {string} workId
 * @param {Array<Object>} [edges]
 * @returns {{ upstream: Array<Object>, downstream: Array<Object> }}
 */
export function partitionScientificEdges(workId, edges = []) {
  if (!Array.isArray(edges)) {
    return { upstream: [], downstream: [] };
  }

  const upstream = [];
  const downstream = [];

  for (const edge of edges) {
    if (!edge || typeof edge !== "object") continue;
    const isOutbound = edge.source_work_id === workId;
    const isInbound = edge.target_work_id === workId;
    if (!isOutbound && !isInbound) continue;

    let polarity = "neutral";
    const relation = edge.relation || "";
    const disposition = edge.disposition || "";

    if (
      relation === "challenges" ||
      relation === "corrects" ||
      relation === "replaces_assumption" ||
      disposition === "contested" ||
      disposition === "refuting"
    ) {
      polarity = "contradicts";
    } else if (
      relation === "builds_on" ||
      relation === "extends" ||
      disposition === "supporting" ||
      disposition === "confirmed"
    ) {
      polarity = "supports";
    }

    if (isOutbound) {
      upstream.push({
        ...edge,
        direction: "outbound",
        polarity,
      });
    } else {
      downstream.push({
        ...edge,
        direction: "inbound",
        polarity,
      });
    }
  }

  return { upstream, downstream };
}
