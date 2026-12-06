/* cache-lint · 试玩页逻辑
   纯 DOM，无框架，无网络。所有计算都来自同目录的 cache-lint.js（src/browser.ts 打出来的 IIFE）。 */
(function () {
  'use strict';

  // ── 价目：只放三个常用模型，价格是 AI Ping 的输入价（元 / 百万 tokens）──
  var MODELS = [
    { id: 'DeepSeek-V4-Flash', input: 1 },
    { id: 'DeepSeek-V4-Pro', input: 3 },
    { id: 'Qwen3.8-Max', input: 12 }
  ];

  // ── 示例：反面（前缀里塞了时钟和 ID）────────────────────────
  var BAD = {
    label: 'unstable-support-agent',
    model: 'DeepSeek-V4-Flash',
    calls: 4000,
    system: [
      '你是「小满」跨境电商客服助手，服务于独立站卖家。',
      '',
      '当前时间：2026-12-06 01:52:33',
      '会话 ID：{{session_id}}',
      '请求 ID：{{request_id}}',
      '用户：Alice Chen <alice@example.com>，租户：tenant_7f3a9c',
      '本次请求被追踪编号：tr_9f2b71c4',
      '',
      '# 角色',
      '你负责处理订单查询、退换货、物流催单三类问题。语气专业、简洁，先给结论再给步骤。',
      '',
      '# 规则',
      '1. 不承诺具体到货时间，只给区间。',
      '2. 涉及退款金额必须复述金额与到账时效。',
      '3. 无法判断时，追问一个最关键的问题，而不是罗列全部问题。',
      '',
      '# 输出格式',
      '- 结论（一句话）',
      '- 依据（2-3 条）',
      '- 下一步（1-3 步）',
      ''
    ].join('\n'),
    tools: [
      {
        name: 'search_orders',
        description: '按邮箱或订单号搜索订单',
        parameters: {
          type: 'object',
          properties: {
            email: { type: 'string', description: '买家邮箱' },
            order_no: { type: 'string', description: '订单号' },
            nonce: { type: 'string', description: '请求随机数，防止重复' }
          },
          required: []
        }
      },
      {
        name: 'get_logistics',
        description: '查询物流轨迹',
        parameters: {
          type: 'object',
          properties: { order_no: { type: 'string', description: '订单号' } },
          required: ['order_no']
        }
      },
      {
        name: 'create_refund',
        description: '创建退款单',
        parameters: {
          type: 'object',
          properties: { order_no: { type: 'string' }, amount: { type: 'number' }, reason: { type: 'string' } },
          required: ['order_no', 'amount']
        }
      }
    ]
  };

  // ── 示例：正面（同样的事，但会变的东西全在缓存点之后）──────────
  var GOOD = {
    label: 'stable-support-agent',
    model: 'DeepSeek-V4-Flash',
    calls: 4000,
    system: [
      '你是「小满」跨境电商客服助手，服务于独立站卖家。',
      '',
      '# 角色',
      '你负责处理订单查询、退换货、物流催单三类问题。语气专业、简洁，先给结论再给步骤。',
      '',
      '# 规则',
      '1. 不承诺具体到货时间，只给区间。',
      '2. 涉及退款金额必须复述金额与到账时效。',
      '3. 无法判断时，追问一个最关键的问题，而不是罗列全部问题。',
      '',
      '# 输出格式',
      '- 结论（一句话）',
      '- 依据（2-3 条）',
      '- 下一步（1-3 步）',
      '',
      '# 运行时上下文',
      '时钟、会话 ID、用户邮箱都在用户消息里给，system prompt 里不写。',
      ''
    ].join('\n'),
    tools: [
      {
        name: 'create_refund',
        description: '创建退款单',
        parameters: {
          type: 'object',
          properties: {
            order_no: { type: 'string', description: '订单号' },
            amount: { type: 'number', description: '退款金额' },
            reason: { type: 'string', description: '退款原因' }
          },
          required: ['order_no', 'amount']
        }
      },
      {
        name: 'get_logistics',
        description: '查询物流轨迹',
        parameters: {
          type: 'object',
          properties: { order_no: { type: 'string', description: '订单号' } },
          required: ['order_no']
        }
      },
      {
        name: 'search_orders',
        description: '按邮箱或订单号搜索订单',
        parameters: {
          type: 'object',
          properties: {
            email: { type: 'string', description: '买家邮箱' },
            order_no: { type: 'string', description: '订单号' }
          },
          required: []
        }
      }
    ]
  };

  // ── 示例：RAG 把检索到的知识片段塞进 system（最贵的一种写法）──
  var RAG = {
    label: 'rag-support-bot',
    model: 'Qwen3.8-Max',
    calls: 8000,
    system: [
      '你是「云仓」SaaS 的售后助手。回答必须只依据下面的知识片段；找不到依据就说不知道。',
      '',
      '## 知识片段（本次检索，每轮不同）',
      '[doc_8821] 退货运费：质量问题商家承担，非质量问题用户承担，运费险理赔上限 25 元。',
      '[doc_1190] 换货时效：签收后 7 天内可申请，超时需人工审核。',
      '[doc_4432] 发票：下单后 48 小时内可修改抬头，已开票需红冲后重开。',
      '[doc_1177] 仓储费：前 30 天免费，第 31 天起 0.5 元/立方/天。',
      '',
      '## 规则',
      '1. 每个结论后面用 [doc_id] 标注来源。',
      '2. 不要复述知识片段原文，用一句话概括。',
      '3. 涉及金额时给出计算过程。',
      '4. 不确定时给出人工客服入口，不要猜。',
      ''
    ].join('\n'),
    tools: [
      {
        name: 'lookup_order',
        description: '按订单号查询订单状态',
        parameters: {
          type: 'object',
          properties: { order_no: { type: 'string', description: '订单号' } },
          required: ['order_no']
        }
      }
    ]
  };

  // ── 中文化的说明。引擎的 message 目前是英文，这里按 ruleId 给出人话；
  //    匹配不到就原样显示引擎输出，以后加新规则页面也不会崩。 ──
  var RULE_TEXT = {
    'cache/no-timestamp': {
      title: '时间戳写进了可缓存前缀',
      why: '前缀里放了一个会走的时钟。每次请求这一行都不一样，从它往后（含工具定义）的整段内容都和上一次对不上，缓存永远命中不了，只能按全价重算。',
      fix: '把时间挪到缓存点之后：放进用户消息或工具结果；确实要留在 system 里，就放到稳定内容的末尾。'
    },
    'cache/no-random-id': {
      title: '会变的 ID 写进了可缓存前缀',
      why: '会话 ID、请求 ID、追踪号每次调用都换新的。放进前缀等于每次都发一份全新的 prompt，前面的内容缓存白建。',
      fix: '把 ID 拼进用户消息；必须出现在 prompt 里时，用占位符放在缓存点之后，由调用方注入。'
    },
    'cache/dynamic-context': {
      title: '每次请求的用户 / 租户上下文混进了前缀',
      why: 'session_id、租户号、追踪号、用户邮箱这些东西，每个请求、每个用户都不一样。它们一旦被渲染进 system prompt 或工具定义，前缀就是一次性的。',
      fix: '把上下文留在模板变量里，放到缓存点之后再渲染；或者干脆塞进这轮的用户消息。'
    },
    'cache/signed-url': {
      title: '带签名或会过期的链接写进了前缀',
      why: '签名 URL 的 token 和过期时间每次都会变，等于前缀里埋了一个定时变化的字段，缓存从这一行开始失效。',
      fix: '把签名链接作为工具结果或用户消息传进去，别写进 system prompt 和工具 schema。'
    },
    'cache/multi-system-message': {
      title: '一次请求里塞了多个 system 消息',
      why: '每轮把 system 消息重新拼一遍，前缀就很难逐字节稳定；不同厂商对多段 system 的处理也不一样，缓存容易白建。',
      fix: '合并成一段固定的 system 消息，会变的部分放到它后面。'
    },
    'cache/tool-order': {
      title: '工具定义不稳定（顺序 / 重名）',
      why: '工具 schema 在缓存前缀里，而且通常是最占 token 的那部分。顺序一变、或者重名导致排序不确定，后面整段缓存立刻作废。',
      fix: '用固定顺序的数组序列化工具，别直接遍历 Object.keys() 或 Map，顺便把重名清掉。'
    },
    'cache/unstable-iteration': {
      title: '用无序集合拼 prompt / 工具列表',
      why: '遍历对象、Map、Set 拼出来的顺序不保证稳定。同样的代码，两次请求序列化出来的字节可能就不一样。',
      fix: '拼之前先排序，或者把顺序写死在一个数组里。'
    },
    'cache/retrieval-in-prefix': {
      title: '检索片段贴进了可缓存前缀',
      why: 'RAG 的知识片段每一轮都不一样，却写在了 system prompt 里。从片段开始往后（含工具定义）全部对不上，缓存每次都是白建。',
      fix: '稳定指令和工具定义放前面，检索结果放进用户消息或工具返回值 —— 它照样会变，但变化发生在缓存点之后。'
    },
    'cache/prefix-drift': {
      title: '两次请求的前缀已经跑偏',
      why: '对比两份快照，前缀在中间某处开始不一致。说明有东西在悄悄变化，缓存从那里断开。',
      fix: '把变化的那一段挪到稳定内容之后，先固定下来再谈缓存。'
    },
    'cost/huge-prefix': {
      title: '可缓存前缀特别大',
      why: '前缀越大，缓存命中的收益越高，但一次不稳定就会把整段重新计费。大前缀对稳定性最敏感。',
      fix: '确认前缀里没有任何会变的东西；用 --diff 对比两次真实请求，把真正稳定的部分锁住。'
    },
    'tooling/schema-quality': {
      title: '工具有个字段没写清楚',
      why: '模型只能靠这些文字理解工具。参数缺描述、schema 太模糊时，模型会乱选工具、乱填参数，多花的调用比缓存钱贵得多。',
      fix: '给每个工具和参数补一句具体描述，参数 schema 显式写成 object；别用一个词的标签糊弄。'
    }
  };

  var SEV_LABEL = { error: '严重', warn: '注意', info: '提示' };
  var SEV_RANK = { error: 2, warn: 1, info: 0 };

  var GRADE_LINE = {
    A: '前缀很干净。会变的东西都在缓存点之后，该命中的缓存基本都能命中。',
    B: '整体还行，但有一两处在拖后腿。修掉之后在线账单会立刻好看一点。',
    C: '缓存被吃掉了一块。前缀里明显有会变的内容，值得花十分钟改掉。',
    D: '前缀基本没法复用，每来一次请求都像第一次见。',
    F: '几乎每次调用都在按全价重算整个前缀，钱基本是明着烧的。'
  };

  // ── DOM ────────────────────────────────────────────────
  var el = {
    system: document.getElementById('system'),
    tools: document.getElementById('tools'),
    model: document.getElementById('model'),
    calls: document.getElementById('calls'),
    run: document.getElementById('run'),
    loadBad: document.getElementById('load-bad'),
    loadRag: document.getElementById('load-rag'),
    loadGood: document.getElementById('load-good'),
    error: document.getElementById('error'),
    target: document.getElementById('result-target'),
    gauge: document.getElementById('gauge'),
    gaugeFill: document.getElementById('gauge-fill'),
    score: document.getElementById('score'),
    grade: document.getElementById('grade'),
    verdictLine: document.getElementById('verdict-line'),
    verdictCounts: document.getElementById('verdict-counts'),
    cost: document.getElementById('cost'),
    costValue: document.getElementById('cost-value'),
    costSub: document.getElementById('cost-sub'),
    findingsTitle: document.getElementById('findings-title'),
    findingsSort: document.getElementById('findings-title').parentNode.querySelector('.findings-sort'),
    findings: document.getElementById('findings'),
    empty: document.getElementById('empty')
  };

  var RING_LENGTH = 2 * Math.PI * 52; // 与 style.css 里的 r=52 对齐
  var currentLabel = BAD.label;

  // ── 小工具 ─────────────────────────────────────────────
  function elNode(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function fmtInt(value) {
    return Number(value).toLocaleString('zh-CN');
  }

  function fmtMoney(value) {
    if (value >= 1000) return '¥' + value.toLocaleString('zh-CN', { maximumFractionDigits: 0 });
    if (value >= 1) return '¥' + value.toFixed(2);
    if (value >= 0.01) return '¥' + value.toFixed(3);
    if (value > 0) return '¥' + value.toFixed(4);
    return '¥0';
  }

  function showError(message) {
    el.error.textContent = message;
    el.error.hidden = false;
  }

  function clearError() {
    el.error.hidden = true;
    el.error.textContent = '';
  }

  // ── 表单 ───────────────────────────────────────────────
  function fillModels() {
    MODELS.forEach(function (model) {
      var option = elNode('option', null, model.id + '  ·  ¥' + model.input + '/M');
      option.value = model.id;
      el.model.appendChild(option);
    });
  }

  function applyExample(example) {
    el.system.value = example.system;
    el.tools.value = JSON.stringify(example.tools, null, 2);
    el.model.value = example.model;
    el.calls.value = String(example.calls);
    currentLabel = example.label;
    el.target.textContent = example.label;
  }

  function readCalls() {
    var raw = String(el.calls.value || '').replace(/[,，\s]/g, '');
    if (raw === '') return { error: '填一下日均调用数，比如 4000。' };
    if (!/^\d+$/.test(raw)) return { error: '日均调用数只填整数，比如 4000。' };
    var calls = parseInt(raw, 10);
    if (calls < 1) return { error: '日均调用数至少是 1。' };
    if (calls > 50000000) return { error: '这个数字有点大，先按 5000 万以内填吧。' };
    return { value: calls };
  }

  function readTools() {
    var text = String(el.tools.value || '').trim();
    if (text === '') return { value: '' };
    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return { error: '工具定义不是合法的 JSON：' + String(error.message || error) };
    }
    if (!Array.isArray(parsed)) {
      return { error: '工具定义要是一个 JSON 数组，最外层是 [ ... ]；没有工具可以直接留空。' };
    }
    return { value: text };
  }

  // ── 渲染 ───────────────────────────────────────────────
  function renderResult(result) {
    var score = typeof result.score === 'number' ? result.score : 0;
    var grade = result.grade || 'F';

    el.score.textContent = String(score);
    el.gauge.dataset.grade = grade;
    el.grade.dataset.grade = grade;
    el.grade.textContent = grade;
    el.gaugeFill.style.strokeDashoffset = String(RING_LENGTH * (1 - Math.max(0, Math.min(1, score / 100))));

    el.verdictLine.textContent = GRADE_LINE[grade] || GRADE_LINE.F;
    renderCounts(result.summary);
    renderCost(result);
    renderFindings(result);

    el.target.textContent = currentLabel;
  }

  function renderCounts(summary) {
    el.verdictCounts.textContent = '';
    var rows = [
      ['error', summary.errors, '严重'],
      ['warn', summary.warnings, '注意'],
      ['info', summary.infos, '提示']
    ];
    rows.forEach(function (row) {
      var count = row[1] || 0;
      var span = elNode('span', count > 0 ? 'c-' + row[0] : 'c-zero', count + ' ' + row[2]);
      el.verdictCounts.appendChild(span);
    });
    if (summary.rulesTriggered) {
      el.verdictCounts.appendChild(elNode('span', 'c-zero', summary.rulesTriggered + ' 条规则命中'));
    }
  }

  function renderCost(result) {
    var cost = result.cost;
    var valueEl = el.costValue;
    var zero = !cost || !cost.wastedPerMonth;
    el.cost.classList.toggle('is-zero', Boolean(zero));

    if (zero) {
      valueEl.textContent = '¥0';
      el.costSub.textContent =
        '前缀里没有检测到会变的片段：' + fmtInt(result.callsPerDay) + ' 次/天的量级下，缓存该命中的地方都能命中。';
      return;
    }

    valueEl.textContent = fmtMoney(cost.wastedPerMonth);
    el.costSub.textContent = '';
    el.costSub.appendChild(document.createTextNode('每次调用多付 '));
    var tokens = elNode('b', null, fmtInt(cost.wastedTokensPerCall));
    el.costSub.appendChild(tokens);
    el.costSub.appendChild(document.createTextNode(' tokens · 每天 '));
    el.costSub.appendChild(elNode('b', null, fmtInt(result.callsPerDay)));
    el.costSub.appendChild(document.createTextNode(' 次 · '));
    el.costSub.appendChild(document.createTextNode(result.model + ' 输入 ¥' + cost.inputPricePerMTok + ' / 百万 tokens'));
  }

  function renderFindings(result) {
    var findings = (result.findings || []).slice();
    el.findings.textContent = '';

    if (findings.length === 0) {
      el.findingsTitle.textContent = '没有发现问题';
      el.findingsSort.hidden = true;
      el.empty.hidden = false;
      return;
    }

    el.empty.hidden = true;
    el.findingsSort.hidden = false;
    el.findingsTitle.textContent = '发现 ' + findings.length + ' 处问题';

    var frag = document.createDocumentFragment();
    groupFindings(findings).forEach(function (group) {
      frag.appendChild(findingCard(group));
    });
    el.findings.appendChild(frag);
  }

  /** 同一个规则命中的多行合并成一张卡：改法一样，没必要重复三遍。 */
  function groupFindings(findings) {
    var order = [];
    var byRule = {};

    findings.forEach(function (finding) {
      var group = byRule[finding.ruleId];
      if (!group) {
        group = { ruleId: finding.ruleId, items: [], impact: 0, severity: 'info' };
        byRule[finding.ruleId] = group;
        order.push(group);
      }
      group.items.push(finding);
      group.impact = Math.max(group.impact, finding.impactTokens || 0);
      if ((SEV_RANK[finding.severity] || 0) > (SEV_RANK[group.severity] || 0)) {
        group.severity = finding.severity;
      }
    });

    order.forEach(function (group) {
      group.items.sort(function (a, b) { return (b.impactTokens || 0) - (a.impactTokens || 0); });
    });

    order.sort(function (a, b) {
      var diff = b.impact - a.impact;
      if (diff !== 0) return diff;
      return (SEV_RANK[b.severity] || 0) - (SEV_RANK[a.severity] || 0);
    });
    return order;
  }

  function findingCard(group) {
    var severity = group.severity === 'warn' || group.severity === 'info' ? group.severity : 'error';
    var gloss = RULE_TEXT[group.ruleId];
    var first = group.items[0] || {};
    var hitLimit = 4;

    var item = elNode('li', 'finding');
    item.dataset.sev = severity;

    var top = elNode('div', 'finding-top');
    var sev = elNode('span', 'sev', SEV_LABEL[severity]);
    sev.dataset.sev = severity;
    top.appendChild(sev);
    top.appendChild(elNode('h3', 'finding-title', (gloss && gloss.title) || first.title || group.ruleId));

    if (group.items.length > 1) {
      top.appendChild(elNode('span', 'finding-count', group.items.length + ' 处'));
    }

    if (group.impact > 0) {
      var impact = elNode('span', 'impact');
      impact.appendChild(document.createTextNode(group.items.length > 1 ? '最多 ≈' : '≈'));
      impact.appendChild(elNode('b', null, fmtInt(group.impact)));
      impact.appendChild(document.createTextNode(' tokens/次'));
      top.appendChild(impact);
    }
    item.appendChild(top);

    if (gloss) {
      item.appendChild(elNode('p', 'finding-msg', gloss.why));
    }

    var hits = elNode('div', 'hits');
    group.items.slice(0, hitLimit).forEach(function (finding) {
      // 没有可摘取的代码行时，把引擎原话放出来，至少能定位到具体是哪个工具
      if (finding.message && (!gloss || (!finding.snippet && group.items.length > 1))) {
        hits.appendChild(elNode('p', 'hit-msg', finding.message));
      }
      if (!finding.snippet) return;
      var hit = elNode('div', 'hit');
      if (finding.line) hit.appendChild(elNode('span', 'ln', String(finding.line)));
      hit.appendChild(elNode('span', 'code', finding.snippet));
      hits.appendChild(hit);
    });
    if (hits.childNodes.length > 0) item.appendChild(hits);

    if (group.items.length > hitLimit) {
      item.appendChild(elNode('p', 'hit-more', '另外还有 ' + (group.items.length - hitLimit) + ' 处同样的写法'));
    }

    var fix = (gloss && gloss.fix) || first.suggestion;
    if (fix) {
      var fixRow = elNode('p', 'finding-fix');
      fixRow.appendChild(elNode('b', null, '怎么改'));
      fixRow.appendChild(document.createTextNode(fix));
      item.appendChild(fixRow);
    }

    return item;
  }

  // ── 主流程 ─────────────────────────────────────────────
  function run() {
    clearError();

    var api = window.__CacheLint || window.CacheLint;
    if (!api || typeof api.lintText !== 'function') {
      showError('打包好的引擎没加载上。在仓库根目录跑一次 node scripts/build-web.mjs，再刷新这个页面。');
      return;
    }

    var system = String(el.system.value || '');
    if (system.trim() === '' && String(el.tools.value || '').trim() === '') {
      showError('先贴一段 system prompt，或者点「载入反面示例」。');
      return;
    }

    var tools = readTools();
    if (tools.error) {
      showError(tools.error);
      return;
    }

    var calls = readCalls();
    if (calls.error) {
      showError(calls.error);
      return;
    }

    var result;
    try {
      result = api.lintText(
        {
          system: system,
          toolsText: tools.value,
          model: el.model.value,
          callsPerDay: calls.value
        },
        { locale: 'zh' }
      );
    } catch (error) {
      showError('体检没跑完：' + String((error && error.message) || error));
      return;
    }

    renderResult(result);
  }

  // ── 事件 ───────────────────────────────────────────────
  el.run.addEventListener('click', run);

  el.loadBad.addEventListener('click', function () {
    applyExample(BAD);
    run();
  });

  el.loadRag.addEventListener('click', function () {
    applyExample(RAG);
    run();
  });

  el.loadGood.addEventListener('click', function () {
    applyExample(GOOD);
    run();
  });

  [el.system, el.tools, el.model, el.calls].forEach(function (input) {
    input.addEventListener('input', function () {
      if (currentLabel !== '自定义配置') {
        currentLabel = '自定义配置';
        el.target.textContent = currentLabel;
      }
    });
    input.addEventListener('keydown', function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        run();
      }
    });
  });

  // ── 启动：带反面示例直接算一次，打开页面就有东西看 ─────────
  fillModels();
  applyExample(BAD);
  run();
})();
