'use strict';

// Converts between Atlassian Document Format (JIRA Cloud REST API v3) and simple Markdown.

function inlineText(nodes) {
  return (nodes || []).map(inlineNode).join('');
}

function applyMarks(text, marks) {
  let out = text;
  const list = marks || [];
  if (list.some((m) => m.type === 'code')) out = '`' + out + '`';
  if (list.some((m) => m.type === 'strong')) out = `**${out}**`;
  if (list.some((m) => m.type === 'em')) out = `*${out}*`;
  if (list.some((m) => m.type === 'strike')) out = `~~${out}~~`;
  const link = list.find((m) => m.type === 'link' && m.attrs && m.attrs.href);
  if (link) out = `[${out}](${link.attrs.href})`;
  return out;
}

function mediaLabel(node) {
  const attrs = node.attrs || {};
  const name = String(attrs.alt || attrs.filename || '').trim();
  return name ? `[Bild/Anhang: ${name}]` : '[Bild/Anhang im Text – siehe Anhänge]';
}

function unknownNode(node, inline) {
  const inner = inline ? inlineText(node.content) : blocks(node.content, '');
  const marker = `[nicht darstellbar: ${node.type}]`;
  return inner.trim() ? `${inner} ${marker}` : marker;
}

function inlineNode(node) {
  if (!node) return '';
  const attrs = node.attrs || {};
  switch (node.type) {
    case 'text': return applyMarks(String(node.text || ''), node.marks);
    case 'hardBreak': return '\n';
    case 'mention': return '@' + String(attrs.text || attrs.id || '').replace(/^@/, '');
    case 'emoji': return String(attrs.text || attrs.shortName || '');
    case 'inlineCard': return String(attrs.url || '');
    case 'status': return `[${attrs.text || ''}]`;
    case 'date': {
      const ts = Number(attrs.timestamp);
      return Number.isFinite(ts) ? new Date(ts).toISOString().slice(0, 10) : '';
    }
    case 'mediaInline': return mediaLabel(node);
    default: return unknownNode(node, true);
  }
}

function prefixLines(text, first, rest) {
  return text.split('\n').map((line, i) => (i === 0 ? first : rest) + line).join('\n');
}

function listBlock(node, indent) {
  const ordered = node.type === 'orderedList';
  const start = Number((node.attrs && node.attrs.order) || 1);
  return (node.content || []).map((item, i) => {
    const marker = ordered ? `${start + i}. ` : '- ';
    const body = blocks(item.content, indent + ' '.repeat(marker.length)).trim();
    return prefixLines(body, indent + marker, '');
  }).join('\n');
}

function tableBlock(node) {
  const rows = (node.content || []).map((row) => (row.content || []).map((cell) => blocks(cell.content, '').trim().replace(/\n+/g, ' ').replace(/\|/g, '\\|')));
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const line = (cells) => '| ' + Array.from({ length: width }, (_, i) => cells[i] || '').join(' | ') + ' |';
  return [line(rows[0]), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n');
}

function blockNode(node, indent) {
  if (!node) return '';
  const attrs = node.attrs || {};
  switch (node.type) {
    case 'paragraph': return inlineText(node.content);
    case 'heading': return '#'.repeat(Math.min(6, Math.max(1, Number(attrs.level) || 1))) + ' ' + inlineText(node.content);
    case 'bulletList':
    case 'orderedList': return listBlock(node, indent);
    case 'taskList': return (node.content || []).map((item) => `${indent}- [${item.attrs && item.attrs.state === 'DONE' ? 'x' : ' '}] ${inlineText(item.content)}`).join('\n');
    case 'codeBlock': {
      const text = (node.content || []).map((t) => String(t.text || '')).join('');
      const fence = '`'.repeat(Math.max(3, ...(text.match(/`+/g) || []).map((s) => s.length + 1)));
      return `${fence}${attrs.language || ''}\n${text}\n${fence}`;
    }
    case 'blockquote': return prefixLines(blocks(node.content, '').trim(), '> ', '> ');
    case 'panel': return prefixLines(`**${attrs.panelType || 'Info'}:** ` + blocks(node.content, '').trim(), '> ', '> ');
    case 'rule': return '---';
    case 'table': return tableBlock(node);
    case 'expand':
    case 'nestedExpand': return `**${attrs.title || 'Details'}**\n\n` + blocks(node.content, '');
    case 'mediaSingle':
    case 'mediaGroup': return (node.content || []).map(mediaLabel).join('\n');
    case 'media': return mediaLabel(node);
    case 'blockCard':
    case 'embedCard': return String(attrs.url || '');
    default: return unknownNode(node, false);
  }
}

function blocks(nodes, indent) {
  return (nodes || []).map((n) => blockNode(n, indent)).filter((s) => s !== '').join('\n\n');
}

function adfToMarkdown(doc) {
  if (!doc) return '';
  if (typeof doc === 'string') return doc.trim();
  return blocks(doc.content, '').replace(/\n{3,}/g, '\n\n').trim();
}

// Inline Markdown: **bold**, `code`, [text](https://…); everything else stays plain text.
const INLINE_RE = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;

function inlineToAdf(text) {
  const out = [];
  const push = (t, marks) => { if (t) out.push(marks ? { type: 'text', text: t, marks } : { type: 'text', text: t }); };
  let last = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    push(text.slice(last, m.index));
    if (m[2] !== undefined) push(m[2], [{ type: 'strong' }]);
    else if (m[3] !== undefined) push(m[3], [{ type: 'code' }]);
    else push(m[4], [{ type: 'link', attrs: { href: m[5] } }]);
    last = m.index + m[0].length;
  }
  push(text.slice(last));
  return out;
}

function linesToInline(lines) {
  const out = [];
  lines.forEach((line, i) => {
    if (i > 0) out.push({ type: 'hardBreak' });
    out.push(...inlineToAdf(line));
  });
  return out;
}

const LIST_RE = /^\s*([-*]|\d+[.)])\s+(.*)$/;
// Any line starting with ``` opens a code block; the language is the first word of the info string (e.g. ```c# title).
const FENCE_RE = /^\s*(`{3,})(.*)$/;

function markdownBlocks(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const content = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = FENCE_RE.exec(line);
    if (fence) {
      const body = [];
      const close = new RegExp(`^\\s*${fence[1]}\`*\\s*$`);
      i++;
      while (i < lines.length && !close.test(lines[i])) body.push(lines[i++]);
      i++;
      const code = body.join('\n');
      const lang = (/^\s*([\w+#.-]+)/.exec(fence[2]) || [])[1];
      content.push({ type: 'codeBlock', attrs: lang ? { language: lang } : {}, content: code ? [{ type: 'text', text: code }] : [] });
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      content.push({ type: 'heading', attrs: { level: heading[1].length }, content: inlineToAdf(heading[2].trim()) });
      i++;
      continue;
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(line)) {
      content.push({ type: 'rule' });
      i++;
      continue;
    }
    const item = LIST_RE.exec(line);
    if (item) {
      const ordered = /\d/.test(item[1]);
      const items = [];
      while (i < lines.length) {
        const m = LIST_RE.exec(lines[i]);
        if (!m || /\d/.test(m[1]) !== ordered) break;
        items.push({ type: 'listItem', content: [{ type: 'paragraph', content: inlineToAdf(m[2].trim()) }] });
        i++;
      }
      content.push(ordered ? { type: 'orderedList', attrs: { order: 1 }, content: items } : { type: 'bulletList', content: items });
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !LIST_RE.test(lines[i]) && !/^(#{1,6})\s+/.test(lines[i]) && !FENCE_RE.test(lines[i])) para.push(lines[i++].trimEnd());
    if (!para.length) para.push(lines[i++].trimEnd());
    content.push({ type: 'paragraph', content: linesToInline(para) });
  }
  return content;
}

// mentions: [{ accountId, displayName }] -> real ADF mentions (only these notify users); footer: italic last line.
function markdownToAdf(text, { mentions = [], footer = '' } = {}) {
  const content = [];
  if (mentions.length) {
    const nodes = [];
    mentions.forEach((m, i) => {
      if (i > 0) nodes.push({ type: 'text', text: ' ' });
      nodes.push({ type: 'mention', attrs: { id: m.accountId, text: '@' + m.displayName } });
    });
    content.push({ type: 'paragraph', content: nodes });
  }
  content.push(...markdownBlocks(text));
  if (footer) {
    content.push({ type: 'rule' }, { type: 'paragraph', content: [{ type: 'text', text: footer, marks: [{ type: 'em' }] }] });
  }
  return { type: 'doc', version: 1, content };
}

module.exports = { adfToMarkdown, markdownToAdf };
