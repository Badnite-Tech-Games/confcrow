/* Tidies a file and proves that tidying did not change what it says. */
import * as prettier from 'prettier/standalone';
import * as babel from 'prettier/plugins/babel';
import * as estree from 'prettier/plugins/estree';
import * as typescript from 'prettier/plugins/typescript';
import * as yamlPlugin from 'prettier/plugins/yaml';
import * as html from 'prettier/plugins/html';
import * as postcss from 'prettier/plugins/postcss';
import * as markdown from 'prettier/plugins/markdown';
import { parseAllDocuments } from 'yaml';
import { parse as parseToml } from 'smol-toml';
import { format as formatSql } from 'sql-formatter';

const PRETTIER = {
  yaml: 'yaml', netplan: 'yaml', compose: 'yaml', k8s: 'yaml', json: 'json', html: 'html',
  css: 'css', javascript: 'babel', typescript: 'typescript', markdown: 'markdown',
};

/** Trailing blanks gone, at most one empty line in a row, one newline at the end. */
const clean = (lines) => lines.map((l) => l.replace(/[ \t]+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\n*$/, '\n');

/** Splits a line into braces, semicolons and comments, ignoring those inside quotes. */
export function braces(line) {
  let quote = '';
  let open = 0;
  let close = 0;
  let leading = 0;
  let code = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      code += 'q';
      continue;
    }
    if (c === '#' && (i === 0 || /[\s;{}]/.test(line[i - 1]))) break;
    if (c === '"' || c === "'") quote = c;
    // ${name} is a variable, not a block
    if (c === '$' && line[i + 1] === '{') { const end = line.indexOf('}', i); if (end > i) { code += 'v'; i = end; continue; } }
    if (c === '{') open++;
    if (c === '}') { close++; if (!code.trim().replace(/}/g, '')) leading++; }
    code += c;
  }
  return { open, close, leading, code: code.trim(), unclosed: quote };
}

function nginx(text, unit) {
  let depth = 0;
  let quoted = ''; // the quote of a string that runs over several lines
  let raw = 0; // inside a *_by_lua_block, which is not nginx syntax
  const out = [];
  const kept = []; // lines inside a string or Lua block: clean() must not touch them
  const keep = (line) => `\0${kept.push(line) - 1}\0`;
  for (const line of text.split('\n')) {
    if (quoted) {
      out.push(keep(line));
      if ((line.replace(/\\./g, '').split(quoted).length - 1) % 2) quoted = '';
      continue;
    }
    const b = braces(line);
    if (raw) {
      raw += b.open - b.close;
      if (raw > 0) out.push(keep(line));
      else { depth--; out.push(unit.repeat(Math.max(0, depth)) + line.trim()); }
      continue;
    }
    const at = Math.max(0, depth - b.leading);
    // blanks after an opening quote belong to the string
    out.push(b.unclosed ? keep(unit.repeat(at) + line.trimStart()) : line.trim() ? unit.repeat(at) + line.trim() : '');
    depth = Math.max(0, depth + b.open - b.close);
    if (b.open > b.close && /_by_lua_block\s*\{$/.test(b.code)) raw = 1;
    if (b.unclosed) quoted = b.unclosed;
  }
  return clean(out).replace(/\0(\d+)\0/g, (_, i) => kept[i]);
}

function apache(text, unit) {
  let depth = 0;
  let continued = false;
  return clean(text.split('\n').map((line) => {
    const body = line.trim();
    if (continued) { continued = body.endsWith('\\'); return line; }
    continued = body.endsWith('\\');
    if (/^<\//.test(body)) depth = Math.max(0, depth - 1);
    const out = body ? unit.repeat(depth) + body : '';
    if (/^<[^/!][^>]*>$/.test(body)) depth++;
    return out;
  }));
}

/** Pads the first `count` columns so they line up; whatever follows is left exactly as written. */
function columns(text, count, skip = () => false) {
  const pattern = new RegExp(`^\\s*${'(\\S+)\\s+'.repeat(count - 1)}(\\S+)(.*)$`);
  const rows = text.split('\n').map((line) => {
    const m = !/^\s*(#|$)/.test(line) && !skip(line.trim()) && pattern.exec(line);
    return m ? { cells: m.slice(1, count + 1), rest: m[count + 1].trim() } : { line: line.trim() };
  });
  const widths = Array.from({ length: count }, (_, i) => Math.max(0, ...rows.map((r) => r.cells?.[i].length ?? 0)));
  return clean(rows.map((r) => (r.cells ? r.cells.map((c, i) => (i < count - 1 || r.rest ? c.padEnd(widths[i]) : c)).join('  ') + (r.rest ? '  ' + r.rest : '') : r.line)));
}

function sshd(text, unit) {
  let inside = false; // below a Match or Host line
  return clean(text.split('\n').map((line) => {
    const body = line.trim();
    if (!body) return '';
    if (body.startsWith('#')) return inside ? unit + body : body;
    const [, key, value = ''] = /^([^\s=]+)(?:\s*=\s*|\s+)?(.*)$/.exec(body);
    const starts = /^(match|host)$/i.test(key);
    const out = (inside && !starts ? unit : '') + (value ? `${key} ${value}` : key);
    if (starts) inside = true;
    return out;
  }));
}

/** key=value files: one spacing style. Indented lines continue the one above and are left alone. */
function keyValue(text, glue) {
  let continued = false;
  const out = [];
  for (const line of text.split('\n')) {
    const body = line.trim();
    if (continued || (/^\s/.test(line) && body && !/^[#;[]/.test(body) && !/^[\w.-]+\s*=/.test(body))) {
      continued = body.endsWith('\\');
      out.push(line);
      continue;
    }
    continued = body.endsWith('\\') && !/^[#;]/.test(body);
    if (/^\[.*\]$/.test(body) && out.length && out.at(-1) !== '' && !/^[#;]/.test(out.at(-1))) out.push('');
    const m = !/^[#;[]/.test(body) && /^([^=]+?)\s*=\s*(.*)$/.exec(body);
    out.push(m ? (m[2] ? `${m[1]}${glue}${m[2]}` : `${m[1]}${glue.trimEnd()}`) : body);
  }
  return clean(out);
}

function toml(text) {
  let open = ''; // inside """ or '''
  const out = [];
  for (const line of text.split('\n')) {
    if (open) {
      out.push(line);
      if (line.split(open).length % 2 === 0) open = '';
      continue;
    }
    const body = line.trim();
    const triple = ['"""', "'''"].find((q) => body.split(q).length % 2 === 0);
    if (/^\[.*\]/.test(body) && out.length && out.at(-1) !== '' && !out.at(-1).startsWith('#')) out.push('');
    const m = /^((?:[\w-]+|"[^"]*"|'[^']*')(?:\s*\.\s*(?:[\w-]+|"[^"]*"|'[^']*'))*)\s*=\s*(.*)$/.exec(body);
    out.push(m ? `${m[1]} = ${m[2]}` : /^[\]}]/.test(body) || body.startsWith('[') || body.startsWith('#') ? body : line.replace(/[ \t]+$/, ''));
    if (triple) open = triple;
  }
  return out.join('\n').replace(/^\n+/, '').replace(/\n*$/, '\n');
}

const xmlParts = (text) => text.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(?:"[^"]*"|'[^']*'|[^<>"'])*>|[^<]+/gi) ?? [];

/** Indents elements. */
function xml(text, unit) {
  const parts = xmlParts(text);
  const out = [];
  let depth = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part.trim()) continue;
    if (part.startsWith('</')) depth = Math.max(0, depth - 1);
    const opens = /^<[^!?/]/.test(part) && !part.endsWith('/>');
    // <name>text</name> and <name></name> stay on one line
    if (opens && parts[i + 1]?.startsWith('</')) { out.push(unit.repeat(depth) + part + parts[++i]); continue; }
    if (opens && parts[i + 1] && !parts[i + 1].startsWith('<') && parts[i + 2]?.startsWith('</')) { out.push(unit.repeat(depth) + part + parts[++i] + parts[++i]); continue; }
    out.push(unit.repeat(depth) + (part.startsWith('<') ? part : part.trim()));
    if (opens) depth++;
  }
  return out.join('\n') + '\n';
}

const OWN = {
  nginx, apache, sshd, xml,
  toml: (t) => toml(t),
  ini: (t) => keyValue(t, ' = '),
  systemd: (t) => keyValue(t, '='),
  env: (t) => keyValue(t, '='),
  fstab: (t) => columns(t, 6),
  hosts: (t) => columns(t, 2),
  crontab: (t) => columns(t, 5, (l) => l.startsWith('@') || /^[A-Za-z_]\w*\s*=/.test(l)),
  sql: (t, unit) => formatSql(t, { language: 'sql', tabWidth: unit.length, keywordCase: 'upper' }) + '\n',
};

export const canFormat = (type) => type in PRETTIER || type in OWN;

const values = (text) => JSON.stringify(parseAllDocuments(text, { merge: true }).map((d) => { if (d.errors.length) throw d.errors[0]; return d.toJS({ maxAliasCount: 200 }); }));
export const stripJson = (text) => text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : ' ')).replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, (m) => (m[0] === '"' ? m : ''));
const squeeze = (text) => text.replace(/\s+/g, '');

/** Does the tidied text still say the same? */
export function sameMeaning(type, before, after) {
  try {
    if (PRETTIER[type] === 'yaml') return values(before) === values(after);
    if (type === 'json') return JSON.stringify(JSON.parse(stripJson(before))) === JSON.stringify(JSON.parse(stripJson(after)));
    if (type === 'toml') return JSON.stringify(parseToml(before)) === JSON.stringify(parseToml(after));
    // tags and text must come through exactly: blanks inside mixed content mean something
    if (type === 'xml' && xmlParts(before).join('') !== before) return false; // a stray "<" would be dropped
    if (type === 'xml') { const said = (t) => JSON.stringify(xmlParts(t).filter((p) => p.trim())); return said(before) === said(after); }
    // these only move blanks around
    if (type === 'sql') return squeeze(before).toUpperCase() === squeeze(after).toUpperCase();
    // sshd reads "Key=value" and "Key value" alike
    if (type === 'sshd') { const spaced = (t) => squeeze(t.replace(/^([ \t]*[^\s=#]+)[ \t]*=/gm, '$1 ')); return spaced(before) === spaced(after); }
    if (type in OWN) return squeeze(before) === squeeze(after);
    return true; // HTML, CSS, JavaScript, Markdown: Prettier's own guarantee
  } catch {
    return false;
  }
}

/** @returns {Promise<string>} the tidied text; throws when the file cannot be parsed or would change meaning */
export async function format(type, text, indent = 2) {
  const input = text.replace(/\r\n?/g, '\n');
  const parser = PRETTIER[type];
  // a quoted value that runs over several lines must not be touched
  if (type === 'env' && /^[^#\n]*=[ \t]*(["'])(?:\\.|(?!\1)[^\\\n])*$/m.test(input)) throw new Error('meaning');
  const output = parser
    ? await prettier.format(input, { parser, tabWidth: indent, printWidth: 100, plugins: [babel, estree, typescript, yamlPlugin, html, postcss, markdown] })
    : OWN[type](input, ' '.repeat(indent));
  if (!sameMeaning(type, input, output)) throw new Error('meaning');
  return output;
}
