#!/usr/bin/env node
/**
 * Render store/article/article.md -> store/article/article.html
 *
 * A deliberately tiny Markdown subset (headings, paragraphs, images, fenced code, tables,
 * lists, blockquotes, rules, bold / inline code / links). No dependencies: the article must
 * stay buildable on a machine where `npm install` is unavailable.
 *
 *   node store/article/build.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(resolve(here, 'article.md'), 'utf8');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');

const lines = src.split('\n');
const out = [];
let i = 0;
let paragraph = [];

function flushParagraph() {
  if (paragraph.length === 0) return;
  out.push(`<p>${inline(paragraph.join(' '))}</p>`);
  paragraph = [];
}

while (i < lines.length) {
  const line = lines[i] ?? '';

  if (line.trim() === '') {
    flushParagraph();
    i++;
    continue;
  }

  // fenced code
  if (line.startsWith('```')) {
    flushParagraph();
    const lang = line.slice(3).trim();
    const body = [];
    i++;
    while (i < lines.length && !(lines[i] ?? '').startsWith('```')) body.push(lines[i++] ?? '');
    i++;
    out.push(`<pre class="code${lang ? ` lang-${lang}` : ''}"><code>${esc(body.join('\n'))}</code></pre>`);
    continue;
  }

  // headings
  const heading = /^(#{1,4})\s+(.*)$/.exec(line);
  if (heading) {
    flushParagraph();
    const level = (heading[1] ?? '#').length;
    out.push(`<h${level}>${inline(heading[2] ?? '')}</h${level}>`);
    i++;
    continue;
  }

  // horizontal rule
  if (/^---+$/.test(line.trim())) {
    flushParagraph();
    out.push('<hr>');
    i++;
    continue;
  }

  // image on its own line
  const image = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line.trim());
  if (image) {
    flushParagraph();
    out.push(
      `<figure><img src="${image[2]}" alt="${esc(image[1] ?? '')}">` +
        (image[1] ? `<figcaption>${inline(image[1])}</figcaption>` : '') +
        '</figure>',
    );
    i++;
    continue;
  }

  // blockquote
  if (line.startsWith('>')) {
    flushParagraph();
    const body = [];
    while (i < lines.length && (lines[i] ?? '').startsWith('>')) body.push((lines[i++] ?? '').replace(/^>\s?/, ''));
    out.push(`<blockquote>${inline(body.join(' '))}</blockquote>`);
    continue;
  }

  // table
  if (line.includes('|') && /^\|/.test(line.trim()) && /^\|[\s:|-]+\|$/.test((lines[i + 1] ?? '').trim())) {
    flushParagraph();
    const header = splitRow(line);
    i += 2;
    const rows = [];
    while (i < lines.length && /^\|/.test((lines[i] ?? '').trim())) rows.push(splitRow(lines[i++] ?? ''));
    out.push(
      '<table><thead><tr>' +
        header.map((c) => `<th>${inline(c)}</th>`).join('') +
        '</tr></thead><tbody>' +
        rows.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') +
        '</tbody></table>',
    );
    continue;
  }

  // ordered / unordered list
  if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
    flushParagraph();
    const ordered = /^\s*\d+\.\s+/.test(line);
    const items = [];
    while (i < lines.length && (/^\s*[-*]\s+/.test(lines[i] ?? '') || /^\s*\d+\.\s+/.test(lines[i] ?? ''))) {
      items.push((lines[i++] ?? '').replace(/^\s*(?:[-*]|\d+\.)\s+/, ''));
    }
    const tag = ordered ? 'ol' : 'ul';
    out.push(`<${tag}>${items.map((it) => `<li>${inline(it)}</li>`).join('')}</${tag}>`);
    continue;
  }

  paragraph.push(line.trim());
  i++;
}
flushParagraph();

function splitRow(row) {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

const title = (/^#\s+(.*)$/m.exec(src)?.[1] ?? 'cache-lint').trim();

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root{--bg:#ffffff;--fg:#1f2328;--dim:#59636e;--line:#d1d9e0;--code-bg:#f6f8fa;--accent:#1a7f37;--warn:#bc4c00}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.85 -apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif}
  .page{max-width:760px;margin:0 auto;padding:56px 24px 96px}
  h1{font-size:30px;line-height:1.35;margin:0 0 20px;letter-spacing:-.3px}
  h2{font-size:22px;margin:44px 0 14px;padding-top:22px;border-top:1px solid var(--line)}
  h3{font-size:18px;margin:32px 0 12px}
  p{margin:14px 0}
  a{color:var(--accent)}
  strong{font-weight:650}
  code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em;background:var(--code-bg);border:1px solid var(--line);border-radius:5px;padding:1px 5px}
  pre.code{background:#0d1117;color:#e6edf3;border-radius:10px;padding:18px 20px;overflow-x:auto;margin:18px 0;font-size:14px;line-height:1.7}
  pre.code code{background:none;border:0;padding:0;color:inherit;font-size:inherit}
  figure{margin:26px 0}
  figure img{width:100%;display:block;border-radius:10px;border:1px solid var(--line)}
  figcaption{color:var(--dim);font-size:13px;text-align:center;margin-top:10px}
  blockquote{margin:22px 0;padding:4px 0 4px 18px;border-left:3px solid var(--line);color:var(--dim)}
  hr{border:0;border-top:1px solid var(--line);margin:44px 0}
  table{width:100%;border-collapse:collapse;margin:20px 0;font-size:15px}
  th,td{border:1px solid var(--line);padding:9px 12px;text-align:left}
  th{background:var(--code-bg);font-weight:600}
  ul,ol{margin:14px 0;padding-left:24px}
  li{margin:6px 0}
  .footer-hint{margin-top:56px;padding-top:18px;border-top:1px solid var(--line);color:var(--dim);font-size:13px}
</style>
</head>
<body>
<main class="page">
${out.join('\n')}
<p class="footer-hint">本文由 cache-lint 的示例直接生成，数字均可复现。</p>
</main>
</body>
</html>
`;

writeFileSync(resolve(here, 'article.html'), html);
console.log(`wrote article.html (${html.length} bytes, ${out.length} blocks)`);
