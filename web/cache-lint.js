"use strict";
var __CacheLint = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/browser.ts
  var browser_exports = {};
  __export(browser_exports, {
    default: () => browser_default,
    lintText: () => lintText
  });

  // src/core/tokenize.ts
  function estimateTokens(text) {
    if (!text) return 0;
    let cjk = 0;
    let other = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code >= 11904 && code <= 40959 || // CJK radicals, kana, CJK unified ideographs
      code >= 44032 && code <= 55215 || // hangul
      code >= 63744 && code <= 64255 || // CJK compatibility ideographs
      code >= 65280 && code <= 65519) {
        cjk++;
      } else {
        other++;
      }
    }
    return Math.ceil(cjk + other / 4);
  }

  // src/core/prefix.ts
  function commonPrefixLength(a, b) {
    const max = Math.min(a.length, b.length);
    let i = 0;
    while (i < max && a.charCodeAt(i) === b.charCodeAt(i)) i++;
    return i;
  }
  function lineColAt(text, index) {
    let line = 1;
    let column = 1;
    const limit = Math.min(index, text.length);
    for (let i = 0; i < limit; i++) {
      if (text.charCodeAt(i) === 10) {
        line++;
        column = 1;
      } else {
        column++;
      }
    }
    return { line, column };
  }
  function lineTextAt(text, index) {
    const start = text.lastIndexOf("\n", Math.max(0, index - 1)) + 1;
    const end = text.indexOf("\n", index);
    const stop = end === -1 ? text.length : end;
    return text.slice(start, stop);
  }
  function analyzePrefix(a, b) {
    const common = commonPrefixLength(a, b);
    const minLength = Math.min(a.length, b.length);
    const divergeAt = common;
    const { line } = lineColAt(a, divergeAt);
    const stableTokens = estimateTokens(a.slice(0, common));
    const totalTokens = estimateTokens(a);
    const stability = totalTokens === 0 ? 1 : Math.min(1, stableTokens / totalTokens);
    return {
      commonPrefixChars: common,
      minLength,
      divergeAt,
      divergeLine: line,
      divergeText: lineTextAt(a, divergeAt).trim().slice(0, 200),
      stableTokens,
      totalTokens,
      stability,
      unstableTokens: Math.max(0, totalTokens - stableTokens)
    };
  }
  function snapshotPrefix(system, tools) {
    const head = system ?? "";
    const tail = tools === void 0 ? "" : JSON.stringify(tools, null, 2);
    return head + (tail ? "\n" + tail : "");
  }

  // src/core/series.ts
  function computeSeriesAnalysis(prefixes) {
    const usable = prefixes.filter((p) => p.length > 0);
    if (usable.length === 0) {
      return {
        requests: 0,
        commonChars: 0,
        commonTokens: 0,
        maxTokens: 0,
        ceiling: 0,
        medianStability: 0,
        minStability: 0,
        worstPair: { index: 1, stability: 0, divergeLine: 1, divergeText: "" },
        stabilityByRequest: []
      };
    }
    let common = usable[0] ?? "";
    for (const prefix of usable.slice(1)) {
      common = common.slice(0, commonPrefixLength(common, prefix));
    }
    const tokenCounts = usable.map((p) => estimateTokens(p));
    const maxTokens = Math.max(...tokenCounts);
    const commonTokens = estimateTokens(common);
    const pairs = [];
    for (let i = 1; i < usable.length; i++) {
      const previous = usable[i - 1] ?? "";
      const current = usable[i] ?? "";
      const shared = commonPrefixLength(previous, current);
      const base = Math.max(1, estimateTokens(previous));
      pairs.push({
        index: i,
        stability: Math.min(1, estimateTokens(previous.slice(0, shared)) / base),
        divergeLine: lineColAt(previous, shared).line,
        divergeText: lineTextAt(previous, shared).trim().slice(0, 160)
      });
    }
    const stabilityByRequest = usable.map(
      (prefix) => Math.min(1, estimateTokens(prefix.slice(0, commonPrefixLength(common, prefix))) / Math.max(1, estimateTokens(prefix)))
    );
    const sorted = [...pairs].sort((a, b) => a.stability - b.stability);
    const worstPair = sorted[0] ?? { index: 1, stability: 0, divergeLine: 1, divergeText: "" };
    const stabilities = pairs.map((p) => p.stability).sort((a, b) => a - b);
    const medianStability = stabilities.length === 0 ? 0 : stabilities[Math.floor(stabilities.length / 2)] ?? 0;
    return {
      requests: usable.length,
      commonChars: common.length,
      commonTokens,
      maxTokens,
      ceiling: maxTokens === 0 ? 0 : Math.min(1, commonTokens / maxTokens),
      medianStability,
      minStability: worstPair.stability,
      worstPair,
      stabilityByRequest
    };
  }

  // src/core/score.ts
  var WEIGHTS = { error: 24, warn: 9, info: 3 };
  function computeScore(findings) {
    const perRule = /* @__PURE__ */ new Map();
    for (const finding of findings) {
      const weight = WEIGHTS[finding.severity] ?? 0;
      perRule.set(finding.ruleId, Math.max(perRule.get(finding.ruleId) ?? 0, weight));
    }
    let penalty = 0;
    for (const value of perRule.values()) penalty += value;
    return Math.max(0, Math.min(100, 100 - penalty));
  }
  function gradeOf(score) {
    if (score >= 90) return "A";
    if (score >= 75) return "B";
    if (score >= 60) return "C";
    if (score >= 40) return "D";
    return "F";
  }

  // src/core/registry.ts
  var registry = /* @__PURE__ */ new Map();
  function registerRule(rule) {
    if (registry.has(rule.id)) throw new Error(`duplicate rule id: ${rule.id}`);
    registry.set(rule.id, rule);
  }
  function listRules() {
    return [...registry.values()];
  }

  // src/cost/prices.json
  var prices_default = {
    source: "https://www.aiping.cn/api/v1/models",
    fetchedAt: "2026-12-06",
    currency: "CNY",
    unit: "per 1M tokens",
    models: [
      {
        id: "bge-reranker-v2-m3",
        input: 0,
        output: 0,
        ctxMin: 4096,
        ctxMax: 8192,
        types: "reranker"
      },
      {
        id: "DeepSeek-OCR",
        input: 0,
        output: 0,
        ctxMin: 8192,
        ctxMax: 8192,
        types: "vlm"
      },
      {
        id: "DeepSeek-OCR-2",
        input: 0,
        output: 0,
        ctxMin: 8192,
        ctxMax: 8192,
        types: "vlm"
      },
      {
        id: "DeepSeek-R1",
        input: 4,
        output: 16,
        ctxMin: 131072,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "DeepSeek-R1-0528",
        input: 4,
        output: 16,
        ctxMin: 98304,
        ctxMax: 163840,
        types: "llm"
      },
      {
        id: "DeepSeek-R1-Distill-Qwen-14B",
        input: 0,
        output: 0,
        ctxMin: 32768,
        ctxMax: 32768,
        types: "llm"
      },
      {
        id: "DeepSeek-V3",
        input: 2,
        output: 8,
        ctxMin: 131072,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "DeepSeek-V3-0324",
        input: 2,
        output: 8,
        ctxMin: 131072,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "DeepSeek-V3.1",
        input: 4,
        output: 12,
        ctxMin: 163840,
        ctxMax: 163840,
        types: "llm"
      },
      {
        id: "DeepSeek-V3.1-Terminus",
        input: 4,
        output: 12,
        ctxMin: 131072,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "DeepSeek-V3.2",
        input: 2,
        output: 3,
        ctxMin: 163840,
        ctxMax: 163840,
        types: "llm"
      },
      {
        id: "DeepSeek-V4-Flash",
        input: 1,
        output: 2,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "DeepSeek-V4-Flash-0731",
        input: 1,
        output: 2,
        ctxMin: 1024e3,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "DeepSeek-V4-Pro",
        input: 3,
        output: 6,
        ctxMin: 1024e3,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "DeepSeek-V4-Pro-0813",
        input: 3,
        output: 6,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "DeepSeek-V4.1-Flash",
        input: 0,
        output: 0,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "DeepSeek-V4.1-Flash-1017",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "Doubao-Seed-2.0-pro",
        input: 3.2,
        output: 16,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "vlm"
      },
      {
        id: "Doubao-Seed-2.1-pro",
        input: 6,
        output: 30,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "vlm"
      },
      {
        id: "Doubao-Seed-2.1-turbo",
        input: 3,
        output: 15,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "vlm"
      },
      {
        id: "Doubao-Seedream-5.5",
        input: 0,
        output: 0.22,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2image",
          "image2image"
        ]
      },
      {
        id: "GLM-4-32B-0414",
        input: 1.89,
        output: 1.89,
        ctxMin: 32768,
        ctxMax: 32768,
        types: "llm"
      },
      {
        id: "GLM-4-9B-0414",
        input: 0,
        output: 0,
        ctxMin: 32768,
        ctxMax: 32768,
        types: "llm"
      },
      {
        id: "GLM-4.5",
        input: 2,
        output: 8,
        ctxMin: 131072,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "GLM-4.5-Air",
        input: 0.8,
        output: 2,
        ctxMin: 131072,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "GLM-4.5V",
        input: 2,
        output: 6,
        ctxMin: 65536,
        ctxMax: 131072,
        types: "vlm"
      },
      {
        id: "GLM-4.6",
        input: 2,
        output: 8,
        ctxMin: 204800,
        ctxMax: 204800,
        types: "llm"
      },
      {
        id: "GLM-4.6V",
        input: 1,
        output: 3,
        ctxMin: 131072,
        ctxMax: 204800,
        types: "vlm"
      },
      {
        id: "GLM-4.7",
        input: 2,
        output: 8,
        ctxMin: 204800,
        ctxMax: 204800,
        types: "llm"
      },
      {
        id: "GLM-4.7-Flash",
        input: 0.5,
        output: 1.5,
        ctxMin: 131072,
        ctxMax: 204800,
        types: "llm"
      },
      {
        id: "GLM-5",
        input: 4,
        output: 18,
        ctxMin: 202752,
        ctxMax: 204800,
        types: "llm"
      },
      {
        id: "GLM-5-Turbo",
        input: 5,
        output: 22,
        ctxMin: 204800,
        ctxMax: 204800,
        types: "llm"
      },
      {
        id: "GLM-5.1",
        input: 6,
        output: 24,
        ctxMin: 202752,
        ctxMax: 206848,
        types: "llm"
      },
      {
        id: "GLM-5.2",
        input: 8,
        output: 28,
        ctxMin: 196608,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "GLM-5.3",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "GLM-5.3-Flash",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "GLM-5.4",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "GLM-Image",
        input: 0,
        output: 0.1,
        ctxMin: 0,
        ctxMax: 0,
        types: "text2image"
      },
      {
        id: "Hy4",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "Hy4-Flash",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "Hy4-preview",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "Kimi-K2-0905",
        input: 4.5,
        output: 16,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "llm"
      },
      {
        id: "Kimi-K2-Instruct",
        input: 4,
        output: 16,
        ctxMin: 131072,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "Kimi-K2-Thinking",
        input: 4,
        output: 16,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "llm"
      },
      {
        id: "Kimi-K2.5",
        input: 4,
        output: 21,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "llm"
      },
      {
        id: "Kimi-K2.6",
        input: 6.5,
        output: 27,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "llm"
      },
      {
        id: "Kimi-K2.7-Code",
        input: 6.5,
        output: 27,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "llm"
      },
      {
        id: "Kimi-K3",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "Kimi-K3.1-Pro",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "Kimi-K3.1-Pro-Highspeed",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "Kling-4.0",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "Kling-4.0-Flash",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "Kling-V2.1",
        input: 0,
        output: 0.1,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2image",
          "image2image"
        ]
      },
      {
        id: "Kling-V2.6",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "Kling-V3",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "Kling-V3-Omni",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "Kling-Video-O1",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "Kolors",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: "text2image"
      },
      {
        id: "MiMo-V2.6-Flash",
        input: 0,
        output: 0,
        ctxMin: 1e6,
        ctxMax: 1e6,
        types: "llm"
      },
      {
        id: "MiMo-V2.6-Pro",
        input: 0,
        output: 0,
        ctxMin: 1e6,
        ctxMax: 1e6,
        types: "llm"
      },
      {
        id: "MiniMax-H3",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "MiniMax-H3-Image",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2image",
          "image2image"
        ]
      },
      {
        id: "MiniMax-H3-Image-Highspeed",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2image",
          "image2image"
        ]
      },
      {
        id: "MiniMax-Hailuo-02",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video"
        ]
      },
      {
        id: "MiniMax-Hailuo-2.3",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video"
        ]
      },
      {
        id: "MiniMax-M1-80k",
        input: 0.8,
        output: 8,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "MiniMax-M2",
        input: 2.1,
        output: 8.4,
        ctxMin: 204800,
        ctxMax: 204800,
        types: "llm"
      },
      {
        id: "MiniMax-M2.1",
        input: 2.1,
        output: 8.4,
        ctxMin: 204800,
        ctxMax: 204800,
        types: "llm"
      },
      {
        id: "MiniMax-M2.5",
        input: 2.1,
        output: 8.4,
        ctxMin: 131072,
        ctxMax: 204800,
        types: "llm"
      },
      {
        id: "MiniMax-M2.7",
        input: 2.1,
        output: 8.4,
        ctxMin: 204800,
        ctxMax: 204800,
        types: "llm"
      },
      {
        id: "MiniMax-M3",
        input: 2.1,
        output: 8.4,
        ctxMin: 524288,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "MiniMax-M3.1-Flash",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "MiniMax-M4",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "MiniMax-Speech-02-hd",
        input: 0,
        output: 3.5,
        ctxMin: 0,
        ctxMax: 0,
        types: "text2audio"
      },
      {
        id: "MiniMax-Speech-2.8-hd",
        input: 0,
        output: 3.5,
        ctxMin: 0,
        ctxMax: 0,
        types: "text2audio"
      },
      {
        id: "Moss-Image-SFT",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: "text2image"
      },
      {
        id: "Qwen-Image-2.0",
        input: 0,
        output: 0.2,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2image",
          "image2image"
        ]
      },
      {
        id: "Qwen-Image-2.0-Pro",
        input: 0,
        output: 0.5,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2image",
          "image2image"
        ]
      },
      {
        id: "Qwen-Max",
        input: 2.4,
        output: 9.6,
        ctxMin: 32768,
        ctxMax: 32768,
        types: "llm"
      },
      {
        id: "Qwen2.5-14B-Instruct",
        input: 0.99,
        output: 0.99,
        ctxMin: 32768,
        ctxMax: 32768,
        types: "llm"
      },
      {
        id: "Qwen2.5-32B-Instruct",
        input: 1.26,
        output: 1.26,
        ctxMin: 32768,
        ctxMax: 32768,
        types: "llm"
      },
      {
        id: "Qwen2.5-72B-Instruct",
        input: 4.13,
        output: 4.13,
        ctxMin: 32768,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "Qwen2.5-7B-Instruct",
        input: 0.35,
        output: 0.35,
        ctxMin: 32768,
        ctxMax: 32768,
        types: "llm"
      },
      {
        id: "Qwen3-14B",
        input: 0.5,
        output: 1.6,
        ctxMin: 32768,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "Qwen3-30B-A3B-Instruct-2507",
        input: 0.7,
        output: 2.8,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "llm"
      },
      {
        id: "Qwen3-32B",
        input: 1,
        output: 4,
        ctxMin: 32768,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "Qwen3-8B",
        input: 0,
        output: 0,
        ctxMin: 32768,
        ctxMax: 131072,
        types: "llm"
      },
      {
        id: "Qwen3-Coder-30B-A3B-Instruct",
        input: 0.7,
        output: 2.8,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "llm"
      },
      {
        id: "Qwen3-Embedding-0.6B",
        input: 0,
        output: 0,
        ctxMin: 8192,
        ctxMax: 32768,
        types: "embedding"
      },
      {
        id: "Qwen3-Embedding-4B",
        input: 0,
        output: 0,
        ctxMin: 8192,
        ctxMax: 32768,
        types: "embedding"
      },
      {
        id: "Qwen3-Embedding-8B",
        input: 0,
        output: 0,
        ctxMin: 8192,
        ctxMax: 32768,
        types: "embedding"
      },
      {
        id: "Qwen3-Reranker-0.6B",
        input: 0,
        output: 0,
        ctxMin: 8192,
        ctxMax: 32768,
        types: "reranker"
      },
      {
        id: "Qwen3-Reranker-8B",
        input: 0,
        output: 0,
        ctxMin: 8192,
        ctxMax: 32768,
        types: "reranker"
      },
      {
        id: "Qwen3-VL-30B-A3B-Instruct",
        input: 0.7,
        output: 2.8,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "vlm"
      },
      {
        id: "Qwen3.5-122B-A10B",
        input: 0.8,
        output: 6.4,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "vlm"
      },
      {
        id: "Qwen3.5-27B",
        input: 0.6,
        output: 4.8,
        ctxMin: 65536,
        ctxMax: 262144,
        types: "vlm"
      },
      {
        id: "Qwen3.5-35B-A3B",
        input: 0.4,
        output: 3.2,
        ctxMin: 65536,
        ctxMax: 262144,
        types: "vlm"
      },
      {
        id: "Qwen3.5-397B-A17B",
        input: 0.8,
        output: 4.8,
        ctxMin: 262144,
        ctxMax: 268288,
        types: "vlm"
      },
      {
        id: "Qwen3.5-4B",
        input: 0,
        output: 0,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "vlm"
      },
      {
        id: "Qwen3.5-9B",
        input: 0.5,
        output: 4,
        ctxMin: 262144,
        ctxMax: 262144,
        types: "vlm"
      },
      {
        id: "Qwen3.5-Flash",
        input: 0.2,
        output: 2,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "vlm"
      },
      {
        id: "Qwen3.5-Plus",
        input: 0.8,
        output: 4.8,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "vlm"
      },
      {
        id: "Qwen3.6-Plus",
        input: 2,
        output: 12,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "Qwen3.7-Max",
        input: 12,
        output: 36,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "Qwen3.7-Plus",
        input: 2,
        output: 8,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "Qwen3.8-27B",
        input: 3,
        output: 12,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "Qwen3.8-Max",
        input: 12,
        output: 36,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "Qwen4-Max",
        input: 0,
        output: 0,
        ctxMin: 1024e3,
        ctxMax: 1024e3,
        types: "llm"
      },
      {
        id: "QwQ-32B",
        input: 1,
        output: 4,
        ctxMin: 40960,
        ctxMax: 40960,
        types: "llm"
      },
      {
        id: "Spark-X2.6",
        input: 0,
        output: 0,
        ctxMin: 1024,
        ctxMax: 1024,
        types: "llm"
      },
      {
        id: "Spark-X2.6-1.7B",
        input: 0,
        output: 0,
        ctxMin: 1048576,
        ctxMax: 1048576,
        types: "llm"
      },
      {
        id: "Spark-X2.6-4B",
        input: 0,
        output: 0,
        ctxMin: 1024,
        ctxMax: 1024,
        types: "llm"
      },
      {
        id: "text-embedding-v1",
        input: 0.7,
        output: 0,
        ctxMin: 2048,
        ctxMax: 2048,
        types: "embedding"
      },
      {
        id: "V2Fun 3D Flash",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2mesh",
          "image2mesh"
        ]
      },
      {
        id: "V2Fun 3D Pro",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2mesh",
          "image2mesh"
        ]
      },
      {
        id: "V2Fun \u89C6\u9891\u52A8\u6355 Pro",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: "video2motion"
      },
      {
        id: "V2Fun \u89C6\u9891\u52A8\u6355 Turbo",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: "video2motion"
      },
      {
        id: "ViduQ2",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "ViduQ2-Pro",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "ViduQ2-Turbo",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "ViduQ3-Pro",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "ViduQ3-Pro-Fast",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "ViduQ3-Turbo",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video",
          "video2video"
        ]
      },
      {
        id: "Wan2.5-I2I-Preview",
        input: 0,
        output: 0.2,
        ctxMin: 0,
        ctxMax: 0,
        types: "image2image"
      },
      {
        id: "Wan2.5-T2I-Preview",
        input: 0,
        output: 0.2,
        ctxMin: 0,
        ctxMax: 0,
        types: "text2image"
      },
      {
        id: "Wan2.6-I2V",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: "image2video"
      },
      {
        id: "Wan2.6-R2V",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: "video2video"
      },
      {
        id: "Wan2.6-T2V",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: "text2video"
      },
      {
        id: "\u5373\u68A6\u56FE\u7247\u751F\u6210 4.0",
        input: 0,
        output: 0.22,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2image",
          "image2image"
        ]
      },
      {
        id: "\u5373\u68A6\u6587\u751F\u56FE 3.0",
        input: 0,
        output: 0.2,
        ctxMin: 0,
        ctxMax: 0,
        types: "text2image"
      },
      {
        id: "\u5373\u68A6\u6587\u751F\u56FE 3.1",
        input: 0,
        output: 0.2,
        ctxMin: 0,
        ctxMax: 0,
        types: "text2image"
      },
      {
        id: "\u5373\u68A6\u89C6\u9891\u751F\u6210 3.0 Pro",
        input: 0,
        output: 0,
        ctxMin: 0,
        ctxMax: 0,
        types: [
          "text2video",
          "image2video"
        ]
      }
    ]
  };

  // src/cost/prices.ts
  var DEFAULT_MODEL = "DeepSeek-V4-Flash";
  var PRICE_SOURCE = prices_default.source;
  var PRICE_FETCHED_AT = prices_default.fetchedAt;
  var cached = null;
  function loadPrices() {
    if (cached) return cached;
    const models = prices_default.models.filter(
      (m) => typeof m.input === "number" && typeof m.output === "number"
    );
    cached = models;
    return models;
  }
  function findPrice(model) {
    const models = loadPrices();
    const wanted = (model ?? DEFAULT_MODEL).toLowerCase();
    const exact = models.find((m) => m.id.toLowerCase() === wanted);
    if (exact) return exact;
    const partial = models.find((m) => m.id.toLowerCase().includes(wanted));
    if (partial) return partial;
    const fallback = models.find((m) => m.id === DEFAULT_MODEL) ?? models[0];
    if (!fallback) throw new Error("price table is empty");
    return fallback;
  }

  // src/cost/estimate.ts
  function estimateCost(input) {
    const price = findPrice(input.model);
    const perCall = input.wastedTokensPerCall / 1e6 * price.input;
    const perDay = perCall * input.callsPerDay;
    return {
      currency: "CNY",
      model: price.id,
      inputPricePerMTok: price.input,
      callsPerDay: input.callsPerDay,
      wastedTokensPerCall: input.wastedTokensPerCall,
      wastedPerCall: round(perCall, 6),
      wastedPerDay: round(perDay, 4),
      wastedPerMonth: round(perDay * 30, 2)
    };
  }
  function round(value, digits) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }
  function formatCny(value) {
    if (value >= 1e3) return `\xA5${(value / 1e3).toFixed(1)}k`;
    if (value >= 1) return `\xA5${value.toFixed(2)}`;
    if (value >= 0.01) return `\xA5${value.toFixed(3)}`;
    return `\xA5${value.toFixed(4)}`;
  }

  // src/rules/rule-utils.ts
  function* iterateLines(text) {
    let offset = 0;
    let index = 0;
    for (; ; ) {
      const newline = text.indexOf("\n", offset);
      if (newline === -1) {
        yield { text: text.slice(offset), index, offset };
        return;
      }
      yield { text: text.slice(offset, newline), index, offset };
      offset = newline + 1;
      index += 1;
    }
  }
  function formatLine(subject, lineIndex) {
    return lineIndex + 1 + (subject.lineOffset ?? 0);
  }
  function impactTokensFrom(ctx, subject, offset) {
    return ctx.helpers.estimateTokens(subject.text.slice(offset));
  }
  function snippetOf(text, max = 160) {
    return text.trim().slice(0, max);
  }
  function subjectDetail(subject) {
    return subject.kind === subject.id ? subject.id : `${subject.kind} \xB7 ${subject.id}`;
  }
  function fileField(subject) {
    return subject.file !== void 0 ? { file: subject.file } : {};
  }
  var CODE_FILE = /\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|py|go|rs|java|kt|kts|rb|php|cs|swift|scala|sh|bash)$/i;
  function isCodeSubject(subject) {
    return subject.kind === "file" && CODE_FILE.test(subject.file ?? subject.id);
  }
  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }
  function collectTools(ctx) {
    const subject = ctx.subjects.find((s) => s.kind === "tools");
    if (subject !== void 0) {
      const parsed = parseToolArray(subject.text);
      if (parsed.length > 0) return { tools: parsed, subject };
    }
    const snapshotTools = ctx.snapshot?.tools;
    const fromSnapshot = Array.isArray(snapshotTools) ? snapshotTools.filter(isRecord) : [];
    if (fromSnapshot.length === 0) {
      return subject !== void 0 ? { tools: [], subject } : { tools: [] };
    }
    return subject !== void 0 ? { tools: fromSnapshot, subject } : { tools: fromSnapshot };
  }
  function parseToolArray(text) {
    try {
      const parsed = JSON.parse(text);
      return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
    } catch {
      return [];
    }
  }
  function toolNamePosition(ctx, subject, name) {
    const needle = `"name": ${JSON.stringify(name)}`;
    const index = subject.text.indexOf(needle);
    if (index === -1) return void 0;
    const position = ctx.helpers.lineColAt(subject.text, index);
    return { line: position.line + (subject.lineOffset ?? 0), column: position.column };
  }
  function codeFenceMask(text) {
    const lines = text.split("\n");
    const mask = new Array(lines.length).fill(false);
    let inFence = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      if (/^\s*(?:```|~~~)/.test(line)) {
        inFence = !inFence;
        mask[i] = true;
        continue;
      }
      mask[i] = inFence;
    }
    return mask;
  }
  function isInlineCodeAt(line, index) {
    let ticks = 0;
    for (let i = 0; i < index && i < line.length; i += 1) {
      if (line.charCodeAt(i) === 96) ticks += 1;
    }
    return ticks % 2 === 1;
  }
  function isQuotedAt(line, index) {
    let i = index - 1;
    while (i >= 0 && (line[i] === " " || line[i] === "	")) i -= 1;
    if (i < 0) return false;
    const char = line[i];
    return char === '"' || char === "'" || char === "`";
  }
  var EXAMPLE_WORDING = /(?:\be\.g\.|for example|for instance|such as|example:|incorrect:|correct:)/i;
  function isDocumentationContext(line, index, fenced) {
    if (fenced) return true;
    if (EXAMPLE_WORDING.test(line)) return true;
    if (/"description"\s*:/.test(line)) return true;
    if (isQuotedAt(line, index)) return true;
    return isInlineCodeAt(line, index);
  }

  // src/rules/cache-no-timestamp.ts
  var TIMESTAMP_RULE_ID = "cache/no-timestamp";
  var DATE_CONTEXT = /(?:\btoday\b|\bcurrent\b|\bnow\b|date\s+is|时间|日期|今天是|当前|服务器时间)/i;
  var LITERAL_PATTERNS = [
    { label: "ISO datetime literal", re: /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?\b/ },
    // A bare date is usually a doc date or a version tag; it only breaks the cache when the
    // line is really about the date, so require a date-context word on the same line.
    {
      label: "date literal",
      re: /\b(19|20)\d{2}[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/,
      requiresDateContext: true
    },
    // Only HH:MM:SS counts: "at 9:00 sharp" and "9:41 ·" are prose times, not prompt clocks.
    // It still needs date context so "midnight (00:00:00)" in a tool description stays quiet.
    {
      label: "clock time with seconds",
      re: /\b(?:[01]?\d|2[0-3]):[0-5]\d:[0-5]\d\b/,
      requiresDateContext: true
    },
    { label: "template now placeholder", re: /\{\{\s*(now|current_time|today|timestamp)\s*\}\}/i },
    // strftime formats are written so this pattern table does not match its own source text.
    { label: "strftime format string", re: /%Y[-/]%m[-/]%d|%H[:]%M[:]%S/ }
  ];
  var HINT_PATTERNS = [
    { label: "current time/date mention", re: /(current\s+(time|date)|当前时间|现在是|今天是|今天日期|服务器时间)/i }
  ];
  var HINT_EVIDENCE = /\{\{[^{}]*\}\}|\b(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2}|\b\d{1,2}:\d{2}(?::\d{2})?(?!\d)/;
  var SNAPSHOT_WORDING = /\b(?:fetched|invoked|snapshot|was run|example)\b/i;
  var GENERATOR_PATTERNS = [
    { label: "new Date call", re: /\bnew\s+Date\s*\(\s*\)/ },
    { label: "Date.now call", re: /\bDate\.now\s*\(\s*\)/ },
    { label: "time.time call", re: /\btime\.time\s*\(\s*\)/ },
    { label: "datetime.now call", re: /\b(datetime|dt)\.now\s*\(/ },
    { label: "moment call", re: /\bmoment\s*\(\s*\)/ },
    { label: "Instant.now call", re: /\bInstant\.now\s*\(/ },
    { label: "System.currentTimeMillis call", re: /\bSystem\.currentTimeMillis\s*\(/ }
  ];
  function findTimestampHit(line, includeLiterals) {
    if (includeLiterals) {
      for (const { label, re, requiresDateContext } of LITERAL_PATTERNS) {
        if (requiresDateContext === true && !DATE_CONTEXT.test(line)) continue;
        const match = re.exec(line);
        if (match) return { label, index: match.index, generator: false };
      }
    }
    for (const { label, re } of GENERATOR_PATTERNS) {
      const match = re.exec(line);
      if (match) return { label, index: match.index, generator: true };
    }
    if (includeLiterals) {
      for (const { label, re } of HINT_PATTERNS) {
        const match = re.exec(line);
        if (match && HINT_EVIDENCE.test(line)) return { label, index: match.index, generator: false };
      }
    }
    return void 0;
  }
  var noTimestampRule = {
    id: TIMESTAMP_RULE_ID,
    title: "Timestamp injected into the cacheable prefix",
    description: "A clock value inside the system prompt or tool schema changes every request, so the provider can never reuse the cached prefix. Everything after it is re-billed at full input price.",
    category: "cache",
    defaultSeverity: "error",
    docs: "rules#cache-no-timestamp",
    detect(ctx) {
      for (const subject of ctx.subjects) {
        const isPrompt = subject.kind !== "file";
        const fenceMask = isPrompt ? codeFenceMask(subject.text) : void 0;
        for (const line of iterateLines(subject.text)) {
          const hit = findTimestampHit(line.text, isPrompt);
          if (!hit) continue;
          if (isPrompt && fenceMask !== void 0) {
            if (isDocumentationContext(line.text, hit.index, fenceMask[line.index] === true)) continue;
            if (SNAPSHOT_WORDING.test(line.text)) continue;
          }
          ctx.report({
            subjectId: subject.id,
            ...fileField(subject),
            line: formatLine(subject, line.index),
            column: hit.index + 1,
            // A generator call in a code file is an indicator, not proof the value reaches
            // the prefix, so it is reported as a warning instead of blocking a build.
            ...isPrompt ? {} : { severity: "warn" },
            message: isPrompt ? `${hit.label} found in the prefix \u2014 it changes between calls and breaks the cache.` : `${hit.label} in source code \u2014 if this value reaches the prompt prefix, the cache misses on every call.`,
            snippet: snippetOf(line.text),
            impactTokens: isPrompt ? impactTokensFrom(ctx, subject, line.offset + hit.index) : 0,
            suggestion: isPrompt ? "Move volatile values out of the cached prefix: put the clock after the stable part, or send it in a user message / tool result instead of the system prompt." : "Generate the timestamp after the prefix is built, or pass it in the user turn; keep prompt-building code free of clock reads.",
            detail: subjectDetail(subject)
          });
        }
      }
    }
  };

  // src/rules/cache-no-random-id.ts
  var RANDOM_ID_RULE_ID = "cache/no-random-id";
  var GENERATOR_PATTERNS2 = [
    { label: "Math.random call", re: /\bMath\.random\s*\(\s*\)/ },
    { label: "crypto.randomUUID call", re: /\b(crypto\.)?randomUUID\s*\(\s*\)/ },
    { label: "uuid call", re: /\buuid(v[1-7])?\s*\(\s*\)/i },
    { label: "nanoid call", re: /\bnanoid\s*\(\s*\)/ },
    { label: "uuid4 call", re: /\buuid4\s*\(\s*\)/ },
    { label: "go uuid.New call", re: /\buuid\.New(String|Random)?\s*\(\)/ },
    { label: "Java UUID.randomUUID call", re: /\bUUID\.randomUUID\s*\(/ }
  ];
  var FIELD_PATTERNS = [
    {
      label: "session/request id field",
      re: /\b(request|trace|span|session|correlation|conversation)[-_]?id\s*[:=]\s*['"]?([A-Za-z0-9][A-Za-z0-9_.:-]{5,})/i
    }
  ];
  function findRandomIdHit(line, includeFields) {
    for (const { label, re } of GENERATOR_PATTERNS2) {
      const match = re.exec(line);
      if (match) return { label, index: match.index, generator: true };
    }
    if (includeFields) {
      for (const { label, re } of FIELD_PATTERNS) {
        const match = re.exec(line);
        if (!match) continue;
        const value = match[2] ?? "";
        if (!/\d/.test(value) && value.length < 12) continue;
        return { label, index: match.index, generator: false };
      }
    }
    return void 0;
  }
  var noRandomIdRule = {
    id: RANDOM_ID_RULE_ID,
    title: "Random identifier injected into the cacheable prefix",
    description: "Request IDs, session IDs and UUIDs change on every call. If they live in the system prompt or tool definitions, every request misses the prompt cache.",
    category: "cache",
    defaultSeverity: "error",
    docs: "rules#cache-no-random-id",
    detect(ctx) {
      for (const subject of ctx.subjects) {
        const isCode = subject.kind === "file";
        const fenceMask = isCode ? void 0 : codeFenceMask(subject.text);
        for (const line of iterateLines(subject.text)) {
          const hit = findRandomIdHit(line.text, !isCode);
          if (!hit) continue;
          if (!isCode && fenceMask !== void 0) {
            if (isDocumentationContext(line.text, hit.index, fenceMask[line.index] === true)) continue;
          }
          ctx.report({
            subjectId: subject.id,
            ...fileField(subject),
            line: formatLine(subject, line.index),
            column: hit.index + 1,
            // A field mention is weaker evidence than a generator call, and a generator in
            // a code file only matters if the value reaches the prefix: both are warnings.
            ...isCode || !hit.generator ? { severity: "warn" } : {},
            message: isCode ? `${hit.label} in source code \u2014 a freshly generated value in the prompt prefix defeats caching.` : `${hit.label} found in the prefix \u2014 a fresh value on every call kills prefix caching.`,
            snippet: snippetOf(line.text),
            impactTokens: isCode ? 0 : impactTokensFrom(ctx, subject, line.offset + hit.index),
            suggestion: isCode ? "Generate identifiers after the prompt prefix is built, and keep fresh ids out of code that renders the prefix." : "Generate IDs after the cacheable prefix, or interpolate them into the user turn. For tool schemas, keep only static, deterministic fields in the prefix.",
            detail: subjectDetail(subject)
          });
        }
      }
    }
  };

  // src/rules/cache-tool-order.ts
  var toolOrderRule = {
    id: "cache/tool-order",
    title: "Tool definitions may reorder between calls",
    description: "Tool definitions are part of the cacheable prefix. If they are built from an unordered source (Map/Set/Object.keys) or contain duplicates, the serialized prefix can change order and invalidate the cache.",
    category: "cache",
    defaultSeverity: "warn",
    docs: "rules#cache-tool-order",
    detect(ctx) {
      const toolsSubject = ctx.subjects.find((s) => s.id.includes("tools") || s.kind === "tools");
      if (toolsSubject) {
        let tools = [];
        try {
          const parsed = JSON.parse(toolsSubject.text);
          if (Array.isArray(parsed)) tools = parsed;
        } catch {
          tools = [];
        }
        if (tools.length >= 2) {
          const names = tools.map((t) => String(t.name ?? "")).filter(Boolean);
          const seen = /* @__PURE__ */ new Set();
          const dups = /* @__PURE__ */ new Set();
          for (const name of names) {
            if (seen.has(name)) dups.add(name);
            seen.add(name);
          }
          if (dups.size > 0) {
            ctx.report({
              subjectId: toolsSubject.id,
              message: `Duplicate tool names: ${[...dups].join(", ")} \u2014 the model cannot tell them apart and the prefix is ambiguous.`,
              severity: "error",
              suggestion: "Give every tool a unique name; duplicates also change ordering behaviour across providers."
            });
          }
          const unsorted = names.some((name, i) => i > 0 && name < (names[i - 1] ?? ""));
          if (unsorted) {
            ctx.report({
              subjectId: toolsSubject.id,
              message: "Tool definitions are not in a stable (sorted) order.",
              severity: "info",
              detail: "Stable order is not required, but emitting them in a deterministic order makes diffs and cache behaviour easier to reason about.",
              suggestion: "Serialise tools from a fixed array instead of an unordered container \u2014 object-key order or Map iteration can change between runs."
            });
          }
        }
      }
      const UNORDERED = /\bObject\.(keys|values|entries)\s*\(|\bnew\s+(Map|Set)\s*\(/;
      const TOOLS_HINT = /\btools?\b|function_?definitions|toolDefs|available_?tools/i;
      for (const subject of ctx.subjects) {
        if (subject.kind !== "file") continue;
        const lines = subject.text.split("\n");
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i] ?? "";
          if (!UNORDERED.test(line)) continue;
          const window = lines.slice(Math.max(0, i - 2), Math.min(lines.length, i + 3)).join("\n");
          if (!TOOLS_HINT.test(window)) continue;
          ctx.report({
            subjectId: subject.id,
            ...subject.file !== void 0 ? { file: subject.file } : {},
            line: i + 1,
            message: "Tool list appears to be derived from an unordered container; the serialized prefix can change between runs.",
            snippet: line.trim().slice(0, 160),
            suggestion: "Sort by tool name (or emit from a fixed array) before serializing.",
            impactTokens: 0
          });
        }
      }
    }
  };

  // src/rules/cache-prefix-drift.ts
  var prefixDriftRule = {
    id: "cache/prefix-drift",
    title: "Prefix changed between two recorded requests",
    description: "When two snapshots are supplied, cache-lint measures the common prefix directly. A short common prefix means most of the prompt is re-billed on every call.",
    category: "cache",
    defaultSeverity: "error",
    docs: "rules#cache-prefix-drift",
    detect(ctx) {
      const prefix = ctx.prefix;
      if (!prefix) return;
      const pct = Math.round(prefix.stability * 100);
      if (prefix.stability >= 0.98) return;
      const severity = prefix.stability < 0.7 ? "error" : prefix.stability < 0.9 ? "warn" : "info";
      ctx.report({
        severity,
        message: `Only ${pct}% of the prefix is stable \u2014 the two requests diverge at line ${prefix.divergeLine}.`,
        detail: prefix.divergeText ? `first difference: ${prefix.divergeText}` : void 0,
        snippet: prefix.divergeText,
        impactTokens: prefix.unstableTokens,
        suggestion: "Move everything that differs between the two requests after the shared prefix. Stable content first, volatile content last."
      });
    }
  };

  // src/rules/cache-retrieval-in-prefix.ts
  var MARKERS = [
    { label: "retrieved-context heading", re: /(知识片段|检索到|检索结果|以下是?(相关)?(资料|文档|片段)|参考资料|引用资料)/ },
    { label: "retrieved-context heading (en)", re: /\b(retrieved (documents?|context|chunks?)|context:|references:|knowledge base|relevant (documents?|passages?))\s*$/i },
    { label: "chunk id line", re: /^\s*\[(doc|chunk|passage|source|ref)[_-]?\d{1,6}\]/i }
  ];
  var retrievalInPrefixRule = {
    id: "cache/retrieval-in-prefix",
    title: "Retrieved context pasted into the cacheable prefix",
    description: "Retrieved documents change on every request. When they sit inside the system prompt (especially before the instructions), the entire prefix \u2014 instructions and tool schemas included \u2014 misses the cache on every call.",
    category: "cache",
    defaultSeverity: "error",
    docs: "rules#cache-retrieval-in-prefix",
    detect(ctx) {
      for (const subject of ctx.subjects) {
        if (subject.kind !== "system" && subject.kind !== "messages") continue;
        const lines = subject.text.split("\n");
        let firstOffset;
        let firstLine = 0;
        let firstSnippet = "";
        let marker;
        let chunkLines = 0;
        let offset = 0;
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i] ?? "";
          let hit;
          for (const { label, re } of MARKERS) {
            if (re.test(line)) {
              hit = label;
              break;
            }
          }
          if (hit && firstOffset === void 0) {
            firstOffset = offset;
            firstLine = i + 1;
            firstSnippet = line.trim().slice(0, 160);
            marker = hit;
          }
          if (/^\s*\[(doc|chunk|passage|source|ref)[_-]?\d{1,6}\]/i.test(line)) chunkLines++;
          offset += line.length + 1;
        }
        if (firstOffset === void 0) continue;
        const retrievalEvidence = /检索|retrieved|chunks?|doc_[0-9]|\bdoc\b/i.test(subject.text);
        if (chunkLines === 0 && !retrievalEvidence) continue;
        const impact = ctx.helpers.estimateTokens(subject.text.slice(firstOffset));
        ctx.report({
          subjectId: subject.id,
          ...subject.file !== void 0 ? { file: subject.file } : {},
          line: firstLine + (subject.lineOffset ?? 0),
          message: `Retrieved context starts here (${marker}). It changes on every request, so everything after it is re-billed.`,
          snippet: firstSnippet,
          impactTokens: impact,
          suggestion: "Put the stable instructions and tool schemas first, and send retrieved chunks in the user message (or as a tool result). The retrieval will still change \u2014 but it will sit after the cacheable prefix.",
          detail: chunkLines > 0 ? `${chunkLines} retrieved chunks detected in this prefix` : void 0
        });
      }
    }
  };

  // src/rules/cache-series-instability.ts
  var seriesInstabilityRule = {
    id: "cache/series-instability",
    title: "Multiple real requests share almost no prefix",
    description: "When a request log is supplied, cache-lint measures the longest prefix shared by every request. That is a hard ceiling on cache hits: anything after the first divergence is re-billed on every call.",
    category: "cache",
    defaultSeverity: "error",
    docs: "rules#cache-series-instability",
    detect(ctx) {
      const series = ctx.series;
      if (!series || series.requests < 2) return;
      const pct = Math.round(series.ceiling * 100);
      const median = Math.round(series.medianStability * 100);
      if (series.ceiling >= 0.95) return;
      const severity = series.ceiling < 0.5 ? "error" : series.ceiling < 0.8 ? "warn" : "info";
      ctx.report({
        severity,
        message: `Across ${series.requests} requests only ${pct}% of the prefix ever repeats \u2014 the other ${100 - pct}% is re-billed every call.`,
        detail: `common prefix: ${series.commonTokens}/${series.maxTokens} tokens; median stability between consecutive requests: ${median}%`,
        snippet: series.worstPair.divergeText ? `worst pair #${series.worstPair.index}: ${series.worstPair.divergeText}` : void 0,
        impactTokens: Math.max(0, series.maxTokens - series.commonTokens),
        suggestion: "Work out what changes between requests and move it after the shared prefix. If nothing can move, caching cannot help this workload \u2014 cut the prefix or switch to a model with cheaper input."
      });
    }
  };

  // src/rules/cache-dynamic-context.ts
  var MAX_FINDINGS_PER_SUBJECT = 3;
  var PATTERNS = [
    {
      // Identifier boundaries, not \b: `session_id` must match, `requested` must not.
      re: /\{\{[^{}]*?(?<![A-Za-z0-9])(?:user|usr|tenant|session|request|req|trace|account|customer|email|profile|auth|uid|visitor|locale|timezone|client)(?![A-Za-z0-9])[^{}]*\}\}/i,
      // `{{user, feedback, project, reference}}` is a type list in docs, not a placeholder.
      reject: /[,;]/
    },
    {
      re: /\$\{[^{}]*?(?<![A-Za-z0-9])(?:user|usr|tenant|session|request|req|trace|account|customer|email|profile|auth)(?![A-Za-z0-9])[^{}]*\}/i
    },
    {
      re: /\b(?:tr|req|sess|trace|span|corr)_[0-9a-f]{6,}\b/i
    },
    {
      re: /\b[\w.%+-]+@(?:example\.(?:com|org|net)|test\.(?:com|org|net)|demo\.(?:com|org|net)|mailinator\.com|localhost)\b/i
    },
    {
      re: /\btenant[_-][0-9a-z]{4,}\b/i
    },
    {
      re: /(?:用户|客户|买家)\s*[:：][^\n]{0,80}?[<\s]([\w.+-]+@[\w.-]+\.[A-Za-z]{2,})/,
      valueGroup: 1
    }
  ];
  var GLOBAL_PATTERNS = PATTERNS.map((pattern) => ({
    ...pattern,
    re: new RegExp(pattern.re.source, pattern.re.flags.includes("g") ? pattern.re.flags : `${pattern.re.flags}g`)
  }));
  var dynamicContextRule = {
    id: "cache/dynamic-context",
    title: "Per-request user/tenant context injected into the cacheable prefix",
    description: "Session ids, tenant ids, trace ids and user identities change per request or per user. When they are interpolated into the system prompt or tool definitions, every call produces a different prefix and nothing can be cached.",
    category: "cache",
    defaultSeverity: "error",
    docs: "rules#cache-dynamic-context",
    detect(ctx) {
      const timestampRuleOff = ctx.options.rules[TIMESTAMP_RULE_ID] === "off";
      const randomIdRuleOff = ctx.options.rules[RANDOM_ID_RULE_ID] === "off";
      for (const subject of ctx.subjects) {
        const includeLiterals = subject.kind !== "file";
        const fenceMask = includeLiterals ? codeFenceMask(subject.text) : void 0;
        let reported = 0;
        for (const line of iterateLines(subject.text)) {
          if (reported >= MAX_FINDINGS_PER_SUBJECT) break;
          if (!timestampRuleOff && findTimestampHit(line.text, includeLiterals) !== void 0) continue;
          if (!randomIdRuleOff && findRandomIdHit(line.text, includeLiterals) !== void 0) continue;
          const values = [];
          const seen = /* @__PURE__ */ new Set();
          let column = 1;
          for (const { re, valueGroup, reject } of GLOBAL_PATTERNS) {
            for (const match of line.text.matchAll(re)) {
              if (values.length === 0) column = (match.index ?? 0) + 1;
              const value = valueGroup !== void 0 ? match[valueGroup] : match[0];
              if (typeof value !== "string" || value.length === 0 || seen.has(value)) continue;
              if (reject !== void 0 && reject.test(match[0])) continue;
              seen.add(value);
              values.push(value);
            }
          }
          if (values.length === 0) continue;
          if (fenceMask !== void 0 && isDocumentationContext(line.text, column - 1, fenceMask[line.index] === true)) {
            continue;
          }
          const message = values.length === 1 ? `Volatile value ${values[0]} in the cacheable prefix \u2014 it is per-request state, so the cached prefix never hits.` : `${values.length} volatile values in the prefix: ${values.join(", ")} \u2014 they change per request, so the cached prefix never hits.`;
          ctx.report({
            subjectId: subject.id,
            ...fileField(subject),
            line: formatLine(subject, line.index),
            column,
            message,
            snippet: snippetOf(line.text),
            impactTokens: impactTokensFrom(ctx, subject, line.offset),
            suggestion: "Move per-request values out of the prefix: interpolate them into the user message or return them from a tool, and keep only byte-stable text in the system prompt and tool schemas.",
            detail: subjectDetail(subject)
          });
          reported += 1;
        }
      }
    }
  };

  // src/rules/cache-unstable-iteration.ts
  var ITERATION_PATTERNS = [
    { label: "Object.keys/values/entries iteration", re: /\bObject\s*\.\s*(?:keys|values|entries)\s*\(/ },
    { label: "for...in loop", re: /\bfor\s*\(\s*(?:const|let|var)\s+[A-Za-z_$][\w$]*\s+in\s+[^)]*\)/ },
    { label: "iteration over entry pairs (Map)", re: /\bfor\s*\(\s*(?:const|let|var)\s*\[[^\]]*\]\s+of\s+/ },
    {
      label: "spread of an unordered collection",
      re: /\.\.\.\s*(?:new\s+(?:Set|Map)\s*\(|[A-Za-z_$][\w$]*\s*\.\s*(?:values|keys|entries)\s*\()/
    },
    { label: "Map/Set iteration method", re: /\.\s*(?:forEach|entries|values|keys)\s*\(/, requiresContainer: true }
  ];
  var CONTEXT = /\b(?:prompt|system|messages?|tools?|tool_?definitions|function_?definitions)\b/i;
  var UNORDERED_CONTAINER = /\bnew\s+(?:Map|Set)\s*[<(]|\b(?:Map|Set)\s*</;
  var TOOL_ORDER_OWNED = /\bObject\s*\.\s*(?:keys|values|entries)\s*\(|\bnew\s+(?:Map|Set)\s*[<(]/;
  var TOOLS_ONLY = /\btools?\b|tool_?definitions|function_?definitions/i;
  var PROMPT_WORD = /\b(?:prompt|system|messages?)\b/i;
  var unstableIterationRule = {
    id: "cache/unstable-iteration",
    title: "Prompt or tool list built by iterating an unordered collection",
    description: "Object.keys/values/entries, for...in, Map iteration and Set spreads have no guaranteed order. If the result is concatenated into the prompt or the tool list, the serialized prefix can change between runs and invalidate the cache.",
    category: "cache",
    defaultSeverity: "warn",
    docs: "rules#cache-unstable-iteration",
    detect(ctx) {
      for (const subject of ctx.subjects) {
        if (!isCodeSubject(subject)) continue;
        const lines = [...iterateLines(subject.text)];
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i];
          if (line === void 0) continue;
          const windowText = lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 4)).map((entry) => entry.text).join("\n");
          if (!CONTEXT.test(windowText)) continue;
          if (TOOL_ORDER_OWNED.test(line.text) && TOOLS_ONLY.test(windowText) && !PROMPT_WORD.test(windowText)) continue;
          for (const pattern of ITERATION_PATTERNS) {
            if (!pattern.re.test(line.text)) continue;
            if (pattern.requiresContainer === true && !UNORDERED_CONTAINER.test(windowText)) continue;
            ctx.report({
              subjectId: subject.id,
              ...fileField(subject),
              line: formatLine(subject, line.index),
              message: `The prompt/tool list is assembled by ${pattern.label} \u2014 iteration order is not guaranteed, so the serialized prefix can change between calls.`,
              snippet: snippetOf(line.text),
              impactTokens: 0,
              suggestion: "Sort the iterated result (e.g. by tool name) or emit from a fixed array before serializing it into the prompt.",
              detail: `${subjectDetail(subject)} \xB7 cache impact depends on the runtime order`
            });
            break;
          }
        }
      }
    }
  };

  // src/rules/cache-multi-system-message.ts
  var PUSH_CALL = /\.\s*(?:unshift|push|splice)\s*\(/;
  var SYSTEM_ROLE = /role\s*:\s*['"]system['"]/i;
  var TYPE_SYSTEM = /type\s*:\s*['"]system['"]/i;
  var LOOP = /\b(?:for|while)\s*\(|\.\s*(?:forEach|map|flatMap|reduce)\s*\(/;
  var multiSystemMessageRule = {
    id: "cache/multi-system-message",
    title: "More than one system message in the request",
    description: "Providers cache the prefix as one byte sequence. Two system messages, or a system message pushed inside a loop, mean the prefix is re-assembled on every turn and cache entries are hard to reuse.",
    category: "cache",
    defaultSeverity: "warn",
    docs: "rules#cache-multi-system-message",
    detect(ctx) {
      const messagesSubject = ctx.subjects.find((subject) => subject.kind === "messages");
      let systemCount = countSnapshotSystemMessages(ctx.snapshot?.messages);
      if (systemCount < 2 && messagesSubject !== void 0) {
        systemCount = countSerializedSystemMessages(messagesSubject.text);
      }
      if (systemCount >= 2) {
        ctx.report({
          ...messagesSubject !== void 0 ? { subjectId: messagesSubject.id } : {},
          severity: "warn",
          message: `Found ${systemCount} system messages in one request \u2014 the prefix is reassembled per turn, so cached prefix entries are hard to reuse.`,
          impactTokens: 0,
          suggestion: "Merge the instructions into a single system message; providers cache the prefix as one contiguous byte sequence."
        });
      }
      for (const subject of ctx.subjects) {
        if (!isCodeSubject(subject)) continue;
        const lines = [...iterateLines(subject.text)];
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i];
          if (line === void 0 || !PUSH_CALL.test(line.text)) continue;
          const windowText = lines.slice(Math.max(0, i - 4), Math.min(lines.length, i + 5)).map((entry) => entry.text).join("\n");
          if (!SYSTEM_ROLE.test(windowText) && !TYPE_SYSTEM.test(windowText)) continue;
          if (!LOOP.test(windowText)) continue;
          ctx.report({
            subjectId: subject.id,
            ...fileField(subject),
            line: formatLine(subject, line.index),
            severity: "warn",
            message: "A system message is pushed inside a loop \u2014 the prefix is rewritten every iteration/turn.",
            snippet: snippetOf(line.text),
            impactTokens: 0,
            suggestion: "Build the system message once before the loop and keep the loop body to non-prefix content.",
            detail: subjectDetail(subject)
          });
        }
      }
    }
  };
  function countSnapshotSystemMessages(messages) {
    if (!Array.isArray(messages)) return 0;
    let count = 0;
    for (const message of messages) {
      const role = typeof message === "object" && message !== null ? message.role : void 0;
      if (typeof role === "string" && role.toLowerCase() === "system") count += 1;
    }
    return count;
  }
  function countSerializedSystemMessages(text) {
    let count = 0;
    for (const line of iterateLines(text)) {
      if (/^\s*\[system\]/i.test(line.text)) count += 1;
    }
    return count;
  }

  // src/rules/cache-signed-url.ts
  var PATTERNS2 = [
    { label: "AWS presigned URL parameter", re: /X-Amz-(?:Signature|Credential|Security-Token|Expires)\s*=/i },
    { label: "Google signed URL parameter", re: /X-Goog-(?:Signature|Credential|Expires)\s*=/i },
    { label: "signature query parameter", re: /[?&]Signature=[^&\s"'`<>]*/ },
    {
      label: "signed/expiring URL query parameter",
      // An empty inline value is fine: code often builds `?token=` + the token variable.
      re: /[?&](?:sig|signature|token|expires|expiry|sas|se|sv|sp|spr|access_token|auth_key)=[^&\s"'`<>]*/i
    }
  ];
  var URL_HINT = /https?:\/\//i;
  var signedUrlRule = {
    id: "cache/signed-url",
    title: "Signed or expiring URL in the cacheable prefix",
    description: "Presigned object URLs and tokenised links carry a signature and an expiry timestamp in the query string. They are different on every request, so any prompt or tool schema that embeds one can never be cached.",
    category: "cache",
    defaultSeverity: "error",
    docs: "rules#cache-signed-url",
    detect(ctx) {
      for (const subject of ctx.subjects) {
        const isCode = subject.kind === "file";
        for (const line of iterateLines(subject.text)) {
          for (const { label, re } of PATTERNS2) {
            const match = re.exec(line.text);
            if (!match) continue;
            if (!URL_HINT.test(line.text) && !/X-(?:Amz|Goog)-/i.test(match[0])) continue;
            ctx.report({
              subjectId: subject.id,
              ...fileField(subject),
              line: formatLine(subject, line.index),
              column: match.index + 1,
              message: `${label} found in the ${isCode ? "source" : "prefix"} \u2014 the signature/expiry changes on every request, so the cached prefix is never reused.`,
              snippet: snippetOf(line.text),
              impactTokens: isCode ? 0 : impactTokensFrom(ctx, subject, line.offset + match.index),
              suggestion: "Never put signed or expiring URLs in the cached prefix; resolve the object in a tool result or the user turn and keep the stable reference in the schema.",
              detail: subjectDetail(subject)
            });
            break;
          }
        }
      }
    }
  };

  // src/rules/cost-huge-prefix.ts
  var HUGE_PREFIX_TOKENS = 8e3;
  var hugePrefixRule = {
    id: "cost/huge-prefix",
    title: "Very large cacheable prefix",
    description: "A prefix of thousands of tokens benefits most from prompt caching \u2014 and suffers most when a single volatile field invalidates it, because the whole expensive prefix is re-billed at full input price.",
    category: "cost",
    defaultSeverity: "info",
    docs: "rules#cost-huge-prefix",
    detect(ctx) {
      let tokens = 0;
      let anchor;
      for (const subject of ctx.subjects) {
        if (subject.kind !== "system" && subject.kind !== "tools") continue;
        tokens += ctx.helpers.estimateTokens(subject.text);
        if (anchor === void 0) anchor = subject;
      }
      if (tokens <= HUGE_PREFIX_TOKENS) return;
      ctx.report({
        ...anchor !== void 0 ? { subjectId: anchor.id } : {},
        message: `The cacheable prefix is ~${tokens} tokens \u2014 caching pays off most at this size, but one unstable field re-bills the whole expensive prefix at full price.`,
        impactTokens: 0,
        suggestion: "Keep the prefix byte-stable (no timestamps, ids or freshly signed URLs) and run --diff between two real requests to confirm the stable part. Trim or move static documents to retrieval if the prefix keeps growing.",
        detail: `threshold: ${HUGE_PREFIX_TOKENS} tokens`
      });
    }
  };

  // src/rules/tooling-schema-quality.ts
  var MIN_EFFECTIVE_LENGTH = 10;
  var MAX_UNDOCUMENTED_LISTED = 4;
  var schemaQualityRule = {
    id: "tooling/schema-quality",
    title: "Tool schema quality issues",
    description: "Thin or undocumented tool definitions make the model guess which tool to call. This does not change cache behaviour, so it never carries impactTokens; it is reported as an info-level maintainability signal.",
    category: "tooling",
    defaultSeverity: "info",
    docs: "rules#tooling-schema-quality",
    detect(ctx) {
      const { tools, subject } = collectTools(ctx);
      for (let index = 0; index < tools.length; index += 1) {
        const tool = tools[index];
        if (tool === void 0) continue;
        const rawName = tool["name"];
        const name = typeof rawName === "string" && rawName.trim().length > 0 ? rawName.trim() : `<tool #${index + 1}>`;
        const issues = [];
        const rawDescription = tool["description"];
        const description = typeof rawDescription === "string" ? rawDescription.trim() : "";
        if (description.length === 0) {
          issues.push("missing description");
        } else {
          const effective = effectiveDescriptionLength(description);
          if (effective < MIN_EFFECTIVE_LENGTH) {
            issues.push(`description is too short (${description.length} chars / ${effective} effective)`);
          }
        }
        const parameters = tool["parameters"];
        if (parameters !== void 0 && parameters !== null) {
          if (!isRecord(parameters)) {
            const actual = Array.isArray(parameters) ? "an array" : `a ${typeof parameters}`;
            issues.push(`"parameters" is ${actual}, expected an object`);
          } else {
            const declaredType = parameters["type"];
            if (typeof declaredType === "string" && declaredType !== "object") {
              issues.push(`"parameters.type" is "${declaredType}", expected "object"`);
            }
            const rawProperties = parameters["properties"];
            const properties = isRecord(rawProperties) ? rawProperties : {};
            const propertyNames = Object.getOwnPropertyNames(properties);
            const required = parameters["required"];
            if (Array.isArray(required) && required.length === 0 && propertyNames.length >= 3) {
              issues.push(`"required" is empty while ${propertyNames.length} parameters are declared`);
            }
            const undocumented = [];
            for (const propertyName of propertyNames) {
              const schema = properties[propertyName];
              const parameterDescription = isRecord(schema) ? schema["description"] : void 0;
              if (typeof parameterDescription !== "string" || parameterDescription.trim().length === 0) {
                undocumented.push(propertyName);
              }
            }
            if (undocumented.length > 0) {
              const shown = undocumented.slice(0, MAX_UNDOCUMENTED_LISTED).join(", ");
              const extra = undocumented.length - MAX_UNDOCUMENTED_LISTED;
              const suffix = extra > 0 ? `, +${extra} more` : "";
              issues.push(`${undocumented.length} parameter(s) without a description (${shown}${suffix})`);
            }
          }
        }
        if (issues.length === 0) continue;
        const position = subject !== void 0 ? toolNamePosition(ctx, subject, name) : void 0;
        ctx.report({
          ...subject !== void 0 ? { subjectId: subject.id } : {},
          ...position !== void 0 ? { line: position.line, column: position.column } : {},
          message: `Tool "${name}" schema: ${issues.join("; ")}.`,
          suggestion: "Give every tool and parameter a concrete description (a short sentence, not a one-word label) and an explicit object parameter schema \u2014 the model selects tools from this text alone.",
          detail: subject !== void 0 ? subjectDetail(subject) : void 0
        });
      }
    }
  };
  function effectiveDescriptionLength(text) {
    let length = 0;
    for (const character of text) {
      const code = character.codePointAt(0) ?? 0;
      const isCjk = code >= 11904 && code <= 40959 || // CJK radicals, kana, CJK unified ideographs
      code >= 44032 && code <= 55215 || // hangul
      code >= 63744 && code <= 64255 || // CJK compatibility ideographs
      code >= 65280 && code <= 65519;
      length += isCjk ? 2 : 1;
    }
    return length;
  }

  // src/rules/index.ts
  var builtinRules = [
    noTimestampRule,
    noRandomIdRule,
    toolOrderRule,
    prefixDriftRule,
    retrievalInPrefixRule,
    seriesInstabilityRule,
    dynamicContextRule,
    unstableIterationRule,
    multiSystemMessageRule,
    signedUrlRule,
    hugePrefixRule,
    schemaQualityRule
  ];
  var registered = false;
  function registerBuiltinRules() {
    if (registered) return;
    for (const rule of builtinRules) registerRule(rule);
    registered = true;
  }
  registerBuiltinRules();

  // src/core/analyze.ts
  var VERSION = "0.1.0";
  var TOOL_NAME = "cache-lint";
  var SEVERITY_RANK = { info: 0, warn: 1, error: 2 };
  function resolveOptions(input, options) {
    const model = options.model ?? input.snapshot?.model ?? DEFAULT_MODEL;
    return {
      model,
      callsPerDay: options.callsPerDay ?? input.snapshot?.callsPerDay ?? 1e3,
      minImpact: options.minImpact ?? 0,
      locale: options.locale ?? "zh",
      rules: options.rules ?? {}
    };
  }
  function lint(input, options = {}) {
    const resolved = resolveOptions(input, options);
    const prefixes = input.diff ? diffPrefixes(input) : void 0;
    const series = input.series && input.series.length >= 2 ? computeSeriesAnalysis(input.series.map((snap) => snapshotPrefix(snap.system, snap.tools))) : void 0;
    const findings = runRules(input, resolved, prefixes, series);
    const filtered = findings.filter((f) => (f.impactTokens ?? 0) >= resolved.minImpact);
    const boosted = filtered.map((f) => ({ ...f, impactTokens: boostImpact(f, input) }));
    const prefixTokens = series ? series.maxTokens : prefixes?.totalTokens ?? cacheablePrefixTokens(input);
    const seriesWaste = series ? Math.max(0, series.maxTokens - series.commonTokens) : 0;
    const rawWaste = Math.max(seriesWaste, boosted.reduce((max, f) => Math.max(max, f.impactTokens ?? 0), 0));
    const wastedTokensPerCall = Math.min(rawWaste, prefixTokens > 0 ? prefixTokens : rawWaste);
    const price = findPrice(resolved.model);
    const cost = estimateCost({
      model: price.id,
      callsPerDay: resolved.callsPerDay,
      wastedTokensPerCall
    });
    const score = computeScore(boosted);
    const summary = {
      errors: boosted.filter((f) => f.severity === "error").length,
      warnings: boosted.filter((f) => f.severity === "warn").length,
      infos: boosted.filter((f) => f.severity === "info").length,
      rulesTriggered: new Set(boosted.map((f) => f.ruleId)).size,
      totalFindings: boosted.length
    };
    const result = {
      tool: { name: TOOL_NAME, version: VERSION },
      target: input.target,
      model: price.id,
      callsPerDay: resolved.callsPerDay,
      score,
      // A lint score is a summary, not a verdict: any error-level finding means the prefix is
      // broken today, so it can never grade above C no matter how few rules fired.
      grade: capGrade(gradeOf(score), summary.errors > 0 ? "C" : "A"),
      findings: sortFindings(boosted),
      summary,
      generatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    if (prefixes) result.prefix = prefixes;
    if (series) result.series = series;
    if (cost.wastedTokensPerCall > 0) result.cost = cost;
    return result;
  }
  function diffPrefixes(input) {
    const a = input.diff?.a;
    const b = input.diff?.b;
    if (!a || !b) return void 0;
    return analyzePrefix(
      snapshotPrefix(a.system, a.tools),
      snapshotPrefix(b.system, b.tools)
    );
  }
  function runRules(input, options, prefix, series) {
    const findings = [];
    const allText = input.subjects.map((s) => s.text).join("\n");
    const helpers = {
      estimateTokens,
      lineColAt,
      allText: () => allText,
      subjectText: (kind) => input.subjects.filter((s) => s.kind === kind).map((s) => s.text).join("\n")
    };
    for (const rule of listRules()) {
      const override = options.rules[rule.id];
      if (override === "off") continue;
      const severity = override ?? rule.defaultSeverity;
      const ctx = {
        input,
        subjects: input.subjects,
        snapshot: input.snapshot,
        options,
        helpers,
        ...prefix !== void 0 ? { prefix } : {},
        ...series !== void 0 ? { series } : {},
        report(payload) {
          const merged = {
            ruleId: rule.id,
            title: payload.title ?? rule.title,
            severity: payload.severity ?? severity,
            message: payload.message,
            ...payload.detail !== void 0 ? { detail: payload.detail } : {},
            ...payload.subjectId !== void 0 ? { subjectId: payload.subjectId } : {},
            ...payload.file !== void 0 ? { file: payload.file } : {},
            ...payload.line !== void 0 ? { line: payload.line } : {},
            ...payload.column !== void 0 ? { column: payload.column } : {},
            ...payload.snippet !== void 0 ? { snippet: payload.snippet } : {},
            ...payload.suggestion !== void 0 ? { suggestion: payload.suggestion } : {},
            ...payload.impactTokens !== void 0 ? { impactTokens: payload.impactTokens } : {},
            ...rule.docs !== void 0 ? { docs: rule.docs } : {}
          };
          findings.push(merged);
        }
      };
      try {
        rule.detect(ctx);
      } catch (error) {
        findings.push({
          ruleId: rule.id,
          title: rule.title,
          severity: "info",
          message: `rule crashed: ${error.message}`
        });
      }
    }
    return findings;
  }
  var CACHE_ORDER = ["system", "tools"];
  function orderedCacheSubjects(input) {
    return input.subjects.map((subject, index) => ({ subject, index })).filter(({ subject }) => CACHE_ORDER.includes(subject.kind)).sort(
      (a, b) => CACHE_ORDER.indexOf(a.subject.kind) - CACHE_ORDER.indexOf(b.subject.kind) || a.index - b.index
    ).map(({ subject }) => subject);
  }
  function cacheablePrefixTokens(input) {
    return orderedCacheSubjects(input).reduce((sum, s) => sum + estimateTokens(s.text), 0);
  }
  function boostImpact(finding, input) {
    const base = finding.impactTokens ?? 0;
    if (base <= 0 || !finding.subjectId) return base;
    const ordered = orderedCacheSubjects(input);
    const index = ordered.findIndex((s) => s.id === finding.subjectId);
    if (index < 0) return base;
    const tail = ordered.slice(index + 1).reduce((sum, s) => sum + estimateTokens(s.text), 0);
    return base + tail;
  }
  var GRADE_ORDER = ["F", "D", "C", "B", "A"];
  function capGrade(grade, ceiling) {
    return GRADE_ORDER.indexOf(grade) <= GRADE_ORDER.indexOf(ceiling) ? grade : ceiling;
  }
  function sortFindings(findings) {
    return [...findings].sort((a, b) => {
      const bySeverity = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
      if (bySeverity !== 0) return bySeverity;
      return (b.impactTokens ?? 0) - (a.impactTokens ?? 0);
    });
  }

  // src/report/markdown.ts
  var SEVERITY_BADGE = {
    error: "\u{1F534} error",
    warn: "\u{1F7E0} warn",
    info: "\u{1F535} info"
  };
  function renderMarkdown(result) {
    const lines = [];
    lines.push(`## cache-lint report`);
    lines.push("");
    const grade = result.grade;
    lines.push(
      `**Score ${result.score}/100 (${grade})** \xB7 ${result.summary.errors} errors \xB7 ${result.summary.warnings} warnings \xB7 ${result.summary.infos} info`
    );
    lines.push("");
    if (result.cost && result.cost.wastedTokensPerCall > 0) {
      lines.push(
        `> \u{1F4B8} Estimated waste: **${formatCny(result.cost.wastedPerMonth)}/month** (${result.cost.wastedTokensPerCall} tokens re-billed per call \xD7 ${result.callsPerDay} calls/day \xB7 ${result.model})`
      );
      lines.push("");
    }
    if (result.prefix) {
      lines.push(
        `> \u{1F9CA} Prefix stability: **${Math.round(result.prefix.stability * 100)}%** (${result.prefix.stableTokens}/${result.prefix.totalTokens} tokens stable, diverges at line ${result.prefix.divergeLine})`
      );
      lines.push("");
    }
    if (result.series) {
      const series = result.series;
      lines.push(
        `> \u{1F4C8} Request log: **${series.requests} requests**, cache ceiling **${Math.round(series.ceiling * 100)}%** (${series.commonTokens}/${series.maxTokens} tokens shared by all), median stability between consecutive requests ${Math.round(series.medianStability * 100)}%.`
      );
      lines.push("");
    }
    if (result.findings.length === 0) {
      lines.push("\u2705 No problems found \u2014 the prompt prefix looks cache-friendly.");
      lines.push("");
      return lines.join("\n");
    }
    lines.push("| # | severity | rule | finding | where | tokens at risk |");
    lines.push("|---|----------|------|---------|-------|----------------|");
    result.findings.forEach((f, i) => {
      const location = f.line ? `:${f.line}` : "";
      const where = f.file ? `${f.file}${location}` : f.subjectId ? `${f.subjectId}${location}` : "\u2014";
      const msg = escapePipes(f.message) + (f.snippet ? `<br><code>${escapePipes(f.snippet)}</code>` : "");
      lines.push(
        `| ${i + 1} | ${SEVERITY_BADGE[f.severity]} | \`${f.ruleId}\` | ${msg} | ${where} | ${f.impactTokens ?? "\u2014"} |`
      );
    });
    lines.push("");
    lines.push("<details><summary>How to fix</summary>");
    lines.push("");
    for (const f of result.findings) {
      if (!f.suggestion) continue;
      lines.push(`- **${f.ruleId}** \u2014 ${f.suggestion}`);
    }
    lines.push("");
    lines.push("</details>");
    lines.push("");
    lines.push('<sub>Generated by <a href="https://github.com/cache-lint/cache-lint">cache-lint</a> \u2014 prompt prefix stability linter.</sub>');
    lines.push("");
    return lines.join("\n");
  }
  function escapePipes(text) {
    return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
  }

  // src/browser.ts
  function lintText(input, options = {}) {
    const subjects = [];
    let tools;
    const system = input.system ?? "";
    if (system.length > 0) subjects.push({ id: "system", kind: "system", text: system });
    const toolsText = (input.toolsText ?? "").trim();
    if (toolsText.length > 0) {
      const parsed = JSON.parse(toolsText);
      if (!Array.isArray(parsed)) throw new Error("tools must be a JSON array");
      tools = parsed;
      subjects.push({ id: "tools", kind: "tools", text: JSON.stringify(tools, null, 2) });
    }
    const lintInput = {
      target: "<browser>",
      subjects,
      snapshot: {
        system,
        ...tools ? { tools } : {},
        ...input.callsPerDay !== void 0 ? { callsPerDay: input.callsPerDay } : {},
        ...input.model !== void 0 ? { model: input.model } : {}
      }
    };
    return lint(lintInput, options);
  }
  var api = { lintText, renderMarkdown };
  globalThis.CacheLint = api;
  var browser_default = api;
  return __toCommonJS(browser_exports);
})();

// cache-lint web bundle v0.1.0 · 2026-12-06T05:12:50.265Z · zero network, zero runtime deps
