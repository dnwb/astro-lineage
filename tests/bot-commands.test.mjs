import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { createTemporaryWorkspace } from "./helpers/temporary-workspace.mjs";
import {
  normalizeDateInput,
  resolveDailyArchiveDate,
  matchBotCommand,
  executeBotCommand,
  handleBotCommand,
  getAvailableDailyDates,
  getAvailableWeeklyIds,
  formatDailyList,
  formatWeeklyList,
} from "../scripts/bot-commands.mjs";

test("normalizeDateInput parses various date formats cleanly", () => {
  assert.equal(normalizeDateInput("2026-10-05"), "2026-10-05");
  assert.equal(normalizeDateInput("2026/10/05"), "2026-10-05");
  assert.equal(normalizeDateInput("2026.10.05"), "2026-10-05");
  assert.equal(normalizeDateInput("20261005"), "2026-10-05");
  assert.equal(normalizeDateInput("10-05", 2026), "2026-10-05");
  assert.equal(normalizeDateInput("10/05", 2026), "2026-10-05");
  assert.equal(normalizeDateInput("10.05", 2026), "2026-10-05");
  assert.equal(normalizeDateInput("10月5日", 2026), "2026-10-05");
  assert.equal(normalizeDateInput("10月05日", 2026), "2026-10-05");
  assert.equal(normalizeDateInput("invalid"), null);
  assert.equal(normalizeDateInput(""), null);
  assert.equal(normalizeDateInput(null), null);
});

test("resolveDailyArchiveDate falls back across years only for yearless input", () => {
  const dates = ["2027-01-02", "2026-12-30", "2026-01-02", "2025-12-30"];
  for (const alias of ["12-30", "12/30", "12.30", "12月30日", " 12月30 "]) {
    assert.equal(resolveDailyArchiveDate(alias, dates, 2027), "2026-12-30");
  }
  assert.equal(resolveDailyArchiveDate("01-02", dates, 2027), "2027-01-02");
  assert.equal(resolveDailyArchiveDate("2026-12-30", dates, 2027), "2026-12-30");
  assert.equal(resolveDailyArchiveDate("2025-12-30", dates, 2027), "2025-12-30");
  for (const explicit of ["2027-12-30", "2027/12/30", "2027.12.30", "20271230"]) {
    assert.equal(resolveDailyArchiveDate(explicit, dates, 2027), "2027-12-30");
  }
  assert.equal(resolveDailyArchiveDate("12-31", dates, 2027), "2027-12-31");
  assert.equal(resolveDailyArchiveDate("12-30", [], 2027), "2027-12-30");
  assert.equal(resolveDailyArchiveDate("invalid", dates, 2027), null);
});

test("matchBotCommand correctly classifies all regular commands with \\ and / and Chinese aliases", () => {
  // 1. \start
  assert.deepEqual(matchBotCommand("\\start")?.type, "start");
  assert.deepEqual(matchBotCommand("/start")?.type, "start");
  assert.deepEqual(matchBotCommand("\\help")?.type, "start");
  assert.deepEqual(matchBotCommand("/帮助")?.type, "start");
  assert.deepEqual(matchBotCommand("帮助")?.type, "start");
  assert.deepEqual(matchBotCommand("指南")?.type, "start");

  // 1.1 \site & Chinese aliases
  assert.deepEqual(matchBotCommand("\\site")?.type, "site");
  assert.deepEqual(matchBotCommand("/site")?.type, "site");
  assert.deepEqual(matchBotCommand("/url")?.type, "site");
  assert.deepEqual(matchBotCommand("公网地址")?.type, "site");
  assert.deepEqual(matchBotCommand("网站地址")?.type, "site");
  assert.deepEqual(matchBotCommand("网址")?.type, "site");

  // 1.2 \subscribe & Chinese aliases
  assert.deepEqual(matchBotCommand("\\subscribe")?.type, "subscribe");
  assert.deepEqual(matchBotCommand("/subscribe")?.type, "subscribe");
  assert.deepEqual(matchBotCommand("/订阅")?.type, "subscribe");
  assert.deepEqual(matchBotCommand("订阅")?.type, "subscribe");

  // 2. \today
  assert.deepEqual(matchBotCommand("\\today")?.type, "today");
  assert.deepEqual(matchBotCommand("/today")?.type, "today");
  assert.deepEqual(matchBotCommand("\\daily")?.type, "today");
  assert.deepEqual(matchBotCommand("/最新")?.type, "today");
  assert.deepEqual(matchBotCommand("最新")?.type, "today");
  assert.deepEqual(matchBotCommand("今日导读")?.type, "today");
  assert.deepEqual(matchBotCommand("今日")?.type, "today");

  // 3. \yesterday
  assert.deepEqual(matchBotCommand("\\yesterday")?.type, "yesterday");
  assert.deepEqual(matchBotCommand("/yesterday")?.type, "yesterday");
  assert.deepEqual(matchBotCommand("\\last_day")?.type, "yesterday");
  assert.deepEqual(matchBotCommand("昨日导读")?.type, "yesterday");
  assert.deepEqual(matchBotCommand("昨天")?.type, "yesterday");

  // 4. \day <date>
  assert.deepEqual(matchBotCommand("\\day 2026-10-05"), {
    type: "day",
    arg: "2026-10-05",
    query: "\\day 2026-10-05",
  });
  assert.deepEqual(matchBotCommand("/day 10-05"), {
    type: "day",
    arg: "10-05",
    query: "/day 10-05",
  });
  assert.deepEqual(matchBotCommand("导读 2026-10-05"), {
    type: "day",
    arg: "2026-10-05",
    query: "导读 2026-10-05",
  });
  assert.deepEqual(matchBotCommand("\\day")?.type, "day_help");
  assert.deepEqual(matchBotCommand("/day")?.type, "day_help");

  // 5. \week & \week pdf
  assert.deepEqual(matchBotCommand("\\week")?.type, "week");
  assert.deepEqual(matchBotCommand("/week")?.type, "week");
  assert.deepEqual(matchBotCommand("\\weekly")?.type, "week");
  assert.deepEqual(matchBotCommand("本周周报")?.type, "week");
  assert.deepEqual(matchBotCommand("周报")?.type, "week");

  assert.deepEqual(matchBotCommand("\\week pdf"), {
    type: "week_pdf",
    arg: null,
    offset: 0,
    query: "\\week pdf",
  });
  assert.deepEqual(matchBotCommand("/week pdf"), {
    type: "week_pdf",
    arg: null,
    offset: 0,
    query: "/week pdf",
  });
  assert.deepEqual(matchBotCommand("周报 pdf"), {
    type: "week_pdf",
    arg: null,
    offset: 0,
    query: "周报 pdf",
  });
  assert.deepEqual(matchBotCommand("本周周报 pdf"), {
    type: "week_pdf",
    arg: null,
    offset: 0,
    query: "本周周报 pdf",
  });
  assert.deepEqual(matchBotCommand("周报pdf"), {
    type: "week_pdf",
    arg: null,
    offset: 0,
    query: "周报pdf",
  });
  assert.deepEqual(matchBotCommand("/week 2026-W41 pdf"), {
    type: "week_pdf",
    arg: "2026-W41",
    offset: 0,
    query: "/week 2026-W41 pdf",
  });
  assert.deepEqual(matchBotCommand("/week pdf 2026-W41"), {
    type: "week_pdf",
    arg: "2026-W41",
    offset: 0,
    query: "/week pdf 2026-W41",
  });

  // 6. \last_week & \last_week pdf
  assert.deepEqual(matchBotCommand("\\last_week")?.type, "last_week");
  assert.deepEqual(matchBotCommand("/last_week")?.type, "last_week");
  assert.deepEqual(matchBotCommand("\\lastweek")?.type, "last_week");
  assert.deepEqual(matchBotCommand("上周周报")?.type, "last_week");
  assert.deepEqual(matchBotCommand("上周")?.type, "last_week");

  assert.deepEqual(matchBotCommand("\\last_week pdf"), {
    type: "week_pdf",
    offset: 1,
    query: "\\last_week pdf",
  });
  assert.deepEqual(matchBotCommand("/last_week pdf"), {
    type: "week_pdf",
    offset: 1,
    query: "/last_week pdf",
  });
  assert.deepEqual(matchBotCommand("上周周报 pdf"), {
    type: "week_pdf",
    offset: 1,
    query: "上周周报 pdf",
  });

  // 7. \list_day
  assert.deepEqual(matchBotCommand("\\list_day")?.type, "list_day");
  assert.deepEqual(matchBotCommand("/list_day")?.type, "list_day");
  assert.deepEqual(matchBotCommand("\\listday")?.type, "list_day");
  assert.deepEqual(matchBotCommand("每日导读列表")?.type, "list_day");
  assert.deepEqual(matchBotCommand("历史导读")?.type, "list_day");

  // 8. \list_week
  assert.deepEqual(matchBotCommand("\\list_week")?.type, "list_week");
  assert.deepEqual(matchBotCommand("/list_week")?.type, "list_week");
  assert.deepEqual(matchBotCommand("\\listweek")?.type, "list_week");
  assert.deepEqual(matchBotCommand("周报列表")?.type, "list_week");
  assert.deepEqual(matchBotCommand("历史周报")?.type, "list_week");

  // 9. Non-command academic questions
  assert.equal(matchBotCommand("总结今天的必读论文"), null);
  assert.equal(matchBotCommand("GRB 221009A 物理机制"), null);
  assert.equal(matchBotCommand("2610.05773v1 主要讲了什么"), null);
  assert.equal(matchBotCommand(""), null);
  assert.equal(matchBotCommand(null), null);
});

test("handleBotCommand handles \\start and returns command manual", async () => {
  const res = await handleBotCommand("\\start");
  assert.equal(res.matched, true);
  assert.match(res.replyText, /AstroLineage/u);
  assert.match(res.replyText, /\\today/u);
  assert.match(res.replyText, /\\yesterday/u);
  assert.match(res.replyText, /\\day/u);
  assert.match(res.replyText, /\\week/u);
  assert.match(res.replyText, /\\week pdf/u);
  assert.match(res.replyText, /\\last_week/u);
  assert.match(res.replyText, /\\list_day/u);
  assert.match(res.replyText, /\\list_week/u);
  assert.match(res.replyText, /\\site/u);
});

test("handleBotCommand handles \\site and returns public and local website URLs", async () => {
  const res = await handleBotCommand("\\site");
  assert.equal(res.matched, true);
  assert.match(res.replyText, /🌐 \*\*AstroLineage 前沿学术知识库入口\*\*/u);
  assert.match(res.replyText, /astro-lineage\.pages\.dev/u);
  assert.match(res.replyText, /10\.131\.43\.83:4321/u);
  assert.match(res.replyText, /arxiv-daily/u);
  assert.match(res.replyText, /arxiv-weekly/u);
});

test("handleBotCommand handles \\subscribe and returns subscription guidance", async () => {
  const res = await handleBotCommand("\\subscribe");
  assert.equal(res.matched, true);
  assert.match(res.replyText, /Subscriptions/u);
  assert.match(res.replyText, /QQ Channel/u);
  assert.match(res.replyText, /Web Reader/u);
});

test("handleBotCommand handles \\today and returns today brief card", async () => {
  const res = await handleBotCommand("\\today");
  assert.equal(res.matched, true);
  assert.match(res.replyText, /# \[「\d\d-\d\d」/u);
  assert.match(res.replyText, /arXiv:/u);
});

test("handleBotCommand handles \\yesterday and returns previous daily edition", async () => {
  const res = await handleBotCommand("\\yesterday");
  assert.equal(res.matched, true);
  assert.match(res.replyText, /# \[「\d\d-\d\d」/u);
  assert.match(res.replyText, /arXiv:/u);
});

test("handleBotCommand handles \\day with valid date and invalid date fallback", async () => {
  const availableDates = await getAvailableDailyDates();
  assert.ok(availableDates.length > 0);
  const targetDate = availableDates[0];

  // 1. Valid date
  const resValid = await handleBotCommand(`\\day ${targetDate}`);
  assert.equal(resValid.matched, true);
  assert.match(resValid.replyText, /# \[/u);
  assert.match(resValid.replyText, /arXiv:/u);

  // 2. Short date format MM-DD
  const shortDate = targetDate.slice(5);
  const resShort = await handleBotCommand(`\\day ${shortDate}`);
  assert.equal(resShort.matched, true);
  assert.match(resShort.replyText, /# \[/u);

  // 3. Non-existent date
  const resInvalid = await handleBotCommand("\\day 2099-01-01");
  assert.equal(resInvalid.matched, true);
  assert.match(resInvalid.replyText, /未找到/u);
  assert.match(resInvalid.replyText, /最近可用日期/u);

  // 4. Missing date
  const resAlone = await handleBotCommand("\\day");
  assert.equal(resAlone.matched, true);
  assert.match(resAlone.replyText, /请指定查询日期/u);
});

test("handleBotCommand handles \\week and returns latest weekly synthesis", async () => {
  const weekIds = await getAvailableWeeklyIds();
  const res = await handleBotCommand("\\week");
  assert.equal(res.matched, true);
  assert.match(res.replyText, /# \[\[\d{4}-W\d\d\]/u);
  assert.match(res.replyText, new RegExp(`\\[${weekIds[0]}\\]`, "u"));
  assert.match(res.replyText, /(研读共 \d+ 篇|papers analyzed|Total Papers)/iu);
  assert.match(res.replyText, /https:\/\/pd\.qq\.com\/s\/[a-zA-Z0-9]+/u);
  assert.match(res.replyText, /(进入周报讨论帖|Join (Weekly|Channel) Discussion)/u);
});

test("handleBotCommand handles \\last_week and returns previous week", async () => {
  const weekIds = await getAvailableWeeklyIds();
  const expectedPrev = weekIds[1] || weekIds[0];
  const res = await handleBotCommand("\\last_week");
  assert.equal(res.matched, true);
  assert.match(res.replyText, /# \[\[\d{4}-W\d\d\]/u);
  assert.match(res.replyText, new RegExp(`\\[${expectedPrev}\\]`, "u"));
  assert.match(res.replyText, /(研读共 \d+ 篇|papers analyzed|Total Papers)/iu);
  assert.match(res.replyText, /https:\/\/pd\.qq\.com\/s\/[a-zA-Z0-9]+/u);
});

test("handleBotCommand handles \\week pdf and returns weekly PDF report package", async (t) => {
  const ws = await createTemporaryWorkspace("astro-lineage-bot-week-pdf-", t);
  const testOptions = {
    publicDir: ws.path,
    distDir: join(ws.path, "dist"),
  };

  const weekIds = await getAvailableWeeklyIds();
  const latestWeek = weekIds[0];

  // Pre-seed cached fixture PDFs and Markdown in ws.path for deterministic bot command reply verification
  for (const wid of weekIds) {
    const outDir = join(ws.path, "arxiv-weekly", wid);
    await mkdir(outDir, { recursive: true });
    await writeFile(
      join(outDir, `weekly-${wid}.pdf`),
      "PDF-FIXTURE-CONTENT-OF-ADEQUATE-SIZE-".repeat(100),
      "utf8"
    );
    await writeFile(join(outDir, `weekly-${wid}.md`), `# Weekly ${wid} Markdown Fixture\n`, "utf8");
  }

  // 1. \week pdf
  const res = await handleBotCommand("\\week pdf", testOptions);
  assert.equal(res.matched, true);
  assert.match(
    res.replyText,
    /📄 \*\*(AstroLineage 前沿学术周报 · .+ 年第 \d+ 周 \(.+\) PDF 精读版|AstroLineage Weekly Report · \d{4}-W\d{2} PDF Edition)\*\*/u
  );
  assert.match(res.replyText, /(📥 \*\*PDF 完整报告下载\*\*|📥 \*\*PDF Report Download\*\*)/u);
  assert.match(
    res.replyText,
    new RegExp(`/arxiv-weekly/${latestWeek}/weekly-${latestWeek}\\.pdf`, "u")
  );
  assert.match(res.replyText, /(🌐 \*\*周报网页在线精读入口\*\*|🌐 \*\*Online Reading\*\*)/u);
  assert.match(
    res.replyText,
    /(📊 \*\*报告概览\*\*：共研读 \d+ 篇文献|📊 \*\*Overview\*\*:\s*\d+\s*papers analyzed)/u
  );

  // 2. /week pdf
  const resSlash = await handleBotCommand("/week pdf", testOptions);
  assert.equal(resSlash.matched, true);
  assert.match(resSlash.replyText, /(PDF 精读版|PDF Edition)/u);

  // 3. \last_week pdf
  const expectedPrev = weekIds[1] || weekIds[0];
  const resLastWeek = await handleBotCommand("\\last_week pdf", testOptions);
  assert.equal(resLastWeek.matched, true);
  assert.match(resLastWeek.replyText, new RegExp(`(${expectedPrev}|\\(${expectedPrev}\\))`, "u"));
  assert.match(
    resLastWeek.replyText,
    new RegExp(`/arxiv-weekly/${expectedPrev}/weekly-${expectedPrev}\\.pdf`, "u")
  );

  // 4. \week <specificWeek> pdf
  const specificWeek = weekIds.find((w) => w === "2026-W41") || weekIds[0];
  const resSpecific = await handleBotCommand(`\\week ${specificWeek} pdf`, testOptions);
  assert.equal(resSpecific.matched, true);
  assert.match(resSpecific.replyText, new RegExp(`(${specificWeek}|\\(${specificWeek}\\))`, "u"));
  assert.match(
    resSpecific.replyText,
    new RegExp(`/arxiv-weekly/${specificWeek}/weekly-${specificWeek}\\.pdf`, "u")
  );
});

test("handleBotCommand handles \\list_day and returns formatted daily list", async () => {
  const res = await handleBotCommand("\\list_day");
  assert.equal(res.matched, true);
  assert.match(res.replyText, /每日前沿导读归档列表/u);
  assert.match(res.replyText, /\\day 2026-/u);
  assert.match(res.replyText, /关注 \d+ 篇/u);
  assert.doesNotMatch(res.replyText, /重点关注/u);
});

test("handleBotCommand on an edition without must-read includes batch note and canonical 关注 without backend jargon", async () => {
  const res = await handleBotCommand("\\day 2026-10-07");
  assert.equal(res.matched, true);
  assert.match(res.replyText, /【批次说明】\*\* 当期无必读突破，关注以下进展/u);
  assert.match(res.replyText, /### 📌 关注/u);
  assert.doesNotMatch(res.replyText, /重点关注/u);
  assert.doesNotMatch(res.replyText, /Worth Knowing/u);
});

test("handleBotCommand handles \\list_week and returns formatted weekly list", async () => {
  const res = await handleBotCommand("\\list_week");
  assert.equal(res.matched, true);
  assert.match(res.replyText, /前沿周报脉络归档列表/u);
  assert.match(res.replyText, /2026-W/u);
});

test("matchBotCommand and handleBotCommand handle \\gcn commands cleanly", async (t) => {
  const ws = await createTemporaryWorkspace("bot-gcn-test-", t);
  const mockGcnIndex = {
    events: {
      "grb-261029a": {
        slug: "grb-261029a",
        primary_id: "GRB 261029A",
        aliases: ["AT 2026ahaw", "GOTO26LLT"],
        event_type: "GRB",
        canonical_t0: { instrument: "Fermi/GBM", utc_iso: "2026-10-29T01:27:03.000Z" },
        best_redshift: { z: 3.27, type: "spectroscopic", instrument: "NOT/ALFOSC" },
        circular_count: 32,
        status: "active",
      },
    },
  };
  const mockLedger = {
    ...mockGcnIndex.events["grb-261029a"],
    photometry_points: [{ dt_hours: 0.2, mag: 13.69, band: "Clear/L" }],
    xray_points: [{ dt_hours: 0.78, flux_erg_cm2_s: 2.8e-11, instrument: "EP-FXT" }],
  };

  await writeFile(join(ws.path, "index.json"), JSON.stringify(mockGcnIndex), "utf8");
  await writeFile(join(ws.path, "grb-261029a.json"), JSON.stringify(mockLedger), "utf8");

  // 1. matchBotCommand matching
  assert.deepEqual(matchBotCommand("\\gcn"), { type: "gcn", arg: null, query: "\\gcn" });
  assert.deepEqual(matchBotCommand("/gcn GRB 261029A"), {
    type: "gcn",
    arg: "GRB 261029A",
    query: "/gcn GRB 261029A",
  });
  assert.deepEqual(matchBotCommand("快讯 GRB 261029A"), {
    type: "gcn",
    arg: "GRB 261029A",
    query: "快讯 GRB 261029A",
  });

  // 2. handleBotCommand listing
  const listRes = await handleBotCommand("\\gcn", { gcnDir: ws.path });
  assert.equal(listRes.matched, true);
  assert.match(listRes.replyText, /NASA GCN 暂现源追踪列表/u);
  assert.match(listRes.replyText, /GRB 261029A/u);

  // 3. handleBotCommand querying target
  const targetRes = await handleBotCommand("\\gcn GRB 261029A", { gcnDir: ws.path });
  assert.equal(targetRes.matched, true);
  assert.match(targetRes.replyText, /GRB 261029A/u);
  assert.match(targetRes.replyText, /AT 2026ahaw/u);
  assert.match(targetRes.replyText, /z = 3.27/u);
  assert.match(targetRes.replyText, /Fermi\/GBM/u);
  assert.match(targetRes.replyText, /零同质化架构/u);
});
