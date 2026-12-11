import { detect, TYPES } from './engine/detect.js';
import { format, canFormat } from './engine/format.js';
import { check } from './engine/check.js';
import { SAMPLES } from './engine/samples.js';
import { createEditor, createMerge } from './editor.js';
import { TEXT } from './i18n.js';

const $ = (id) => document.getElementById(id);
const el = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
let token = location.hash.slice(1) || sessionStorage.getItem('token');
// the browser fallback hands over a key that works once and gets the real one for it
const session = token?.startsWith('once-')
  ? fetch('session', { method: 'POST', headers: { 'X-Once': token.slice(5) } }).then((r) => r.json()).then((r) => {
    token = r.token;
    sessionStorage.setItem('token', token);
    history.replaceState(null, '', location.pathname);
  }).catch(() => { token = sessionStorage.getItem('token'); })
  : null;
if (!session) sessionStorage.setItem('token', token);
history.replaceState(null, '', location.pathname);

const prefs = { theme: '', lang: navigator.language.startsWith('tr') ? 'tr' : 'en', indent: 2 };
const t = (key, ...values) => values.reduce((text, v, i) => text.replaceAll(`{${i}}`, () => v), TEXT[prefs.lang][key]);
/** English needs its own wording for exactly one. */
const count = (key, n) => t(n === 1 && TEXT[prefs.lang][key + '1'] ? key + '1' : key, n);
/** The system dialogs only exist inside our own window. */
const native = typeof window.external?.sendMessage === 'function';

const docs = [];
let current = null;
let mode = 'edit';
let proposal = null; // tidied text waiting for a yes or no
let merge = null;
let info = { app: '', opened: [] };
let counter = 0;

async function api(path, body) {
  if (session) await session;
  const res = await fetch('api/' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-Token': token, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(data.error ?? res.status);
  return data;
}

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500);
}

const editor = createEditor($('editor'), (text) => {
  if (!current) return;
  current.text = text;
  proposal = null;
  $('save').disabled = !!current.id && !dirty(current);
  schedule();
  renderList();
  tellDirty();
});

const dirty = (d) => d.text !== d.saved || d.crlf !== d.savedCrlf;
function tellDirty() {
  if (native) window.external.sendMessage(JSON.stringify({ type: 'dirty', value: docs.some(dirty) }));
}

/* ── documents ── */
function analyse(d) {
  d.issues = check(d.type, d.text, { crlf: d.crlf }).map((i) => ({ ...i, message: i[prefs.lang] }));
}

function addDoc({ id = null, name, path = '', text, crlf = false, bom = false, stamp = null }) {
  const found = detect(path || name, text);
  const d = { key: ++counter, id, name, path, text, saved: text, crlf, savedCrlf: crlf, bom, stamp, type: found.type, by: found.by };
  d.state = editor.state(text, d.type, prefs.indent);
  analyse(d);
  docs.push(d);
  return d;
}

function select(d) {
  if (current) current.state = editor.view.state;
  current = d;
  proposal = null;
  mode = 'edit';
  document.body.classList.toggle('blank', !d);
  if (d) {
    editor.show(d.state);
    editor.mark(d.issues);
  }
  render();
}

/** Adds files the app handed over by id; the same file is not listed twice. */
async function openIds(files) {
  const added = [];
  for (const f of files) {
    const known = docs.find((d) => d.id === f.id);
    if (known) { added.push(known); continue; }
    try {
      const c = await api('files/' + f.id);
      added.push(addDoc({ id: f.id, name: f.name, path: f.path, text: c.text, crlf: c.crlf, bom: c.bom, stamp: c.stamp }));
    } catch (e) {
      if (files.length === 1) toast(t(TEXT.en[e.message] ? e.message : 'missing', f.name));
    }
  }
  if (!added.length) return;
  if (files.length > 1) toast(t('scanned', added.length, added.filter((d) => d.issues.some((i) => i.level === 'error')).length));
  // after a scan, show the file that needs attention first
  const worst = (d) => d.issues.filter((i) => i.level === 'error').length * 100 + d.issues.filter((i) => i.level === 'warn').length;
  select(files.length > 1 ? [...added].sort((a, b) => worst(b) - worst(a))[0] : added[0]);
}

/** Files dropped or picked in a plain browser: we get their content but not where they live. */
async function openBlobs(list) {
  let last = null;
  const many = list.length > 1;
  for (const file of [...list].slice(0, 400)) {
    const name = file.webkitRelativePath || file.name;
    if (file.size > 2 * 1024 * 1024) { if (!many) toast(t('large', name)); continue; }
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer()); } catch { if (!many) toast(t('encoding', name)); continue; }
    if (text.includes('\0')) { if (!many) toast(t('binary', name)); continue; }
    const bom = text.startsWith('﻿');
    if (bom) text = text.slice(1);
    last = addDoc({ name: file.name, path: file.webkitRelativePath, text: text.replaceAll('\r\n', '\n'), crlf: text.includes('\r\n'), bom });
  }
  if (last) select(last);
}

function close(d) {
  if (dirty(d) && !confirmClose(d)) return;
  const at = docs.indexOf(d);
  docs.splice(at, 1);
  if (d === current) { current = null; select(docs[Math.min(at, docs.length - 1)] ?? null); } else renderList();
  tellDirty();
}

/** Asking twice instead of a pop-up box: the second click within a few seconds closes. */
let asked = null;
function confirmClose(d) {
  if (asked === d) { asked = null; return true; }
  asked = d;
  toast(t('closeAsk', d.name) + ' (×)');
  setTimeout(() => { asked = null; }, 4000);
  return false;
}

/* ── actions ── */
const ask = (message) => window.external.sendMessage(JSON.stringify(message));
const openFiles = () => (native ? ask({ type: 'open' }) : $('pickFiles').click());
const openFolder = () => (native ? ask({ type: 'folder' }) : $('pickFolder').click());
const newDoc = () => { select(addDoc({ name: t('untitled'), text: '' })); editor.view.focus(); };

async function tidy() {
  if (!current || !canFormat(current.type)) return;
  const d = current;
  try {
    const out = await format(d.type, d.text, prefs.indent);
    if (d !== current) return;
    if (out === d.text) return toast(t('already'));
    proposal = out;
    mode = 'compare';
    render();
  } catch (e) {
    toast(t(e.message === 'meaning' ? 'meaning' : 'cannot'));
  }
}

async function save() {
  const d = current;
  if (!d) return;
  const body = { text: d.text, crlf: d.crlf, bom: d.bom };
  try {
    if (d.id) {
      if (!dirty(d)) return;
      const done = await api('files/' + d.id, { ...body, stamp: d.stamp });
      d.stamp = done.stamp;
      Object.assign(d, { saved: body.text, savedCrlf: body.crlf });
      toast(t('saved'));
    } else if (native) {
      return ask({ type: 'saveAs', name: d.name, ...body, key: d.key });
    } else {
      const done = await api('download', { name: d.name === t('untitled') ? 'untitled.txt' : d.name, ...body });
      Object.assign(d, { saved: body.text, savedCrlf: body.crlf });
      toast(t('savedNew', done.path));
    }
  } catch (e) {
    toast(t(TEXT.en[e.message] ? e.message : 'io', d.name));
  }
  render();
  tellDirty();
}

let saving = null; // the document a save dialog is open for
if (native) {
  window.external.receiveMessage((raw) => {
    const m = JSON.parse(raw);
    if (m.type === 'opened') openIds(m.files);
    else if (m.type === 'failed') toast(t('denied', ''));
    else if (m.type === 'saved' && m.file && saving) {
      if (m.problem) return toast(t(TEXT.en[m.problem] ? m.problem : 'io', m.file.name));
      Object.assign(saving, { id: m.file.id, name: m.file.name, path: m.file.path, stamp: m.stamp, saved: saving.sent, savedCrlf: saving.crlf });
      toast(t('savedNew', m.file.path));
      render();
      tellDirty();
    }
  });
}

/* ── drawing ── */
let timer;
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!current) return;
    // an empty page learns its type from what was pasted
    if (current.by !== 'you' && !current.id && !current.path) {
      const found = detect(current.name, current.text);
      if (found.type !== current.type) { current.type = found.type; current.by = found.by; editor.retype(found.type); }
    }
    analyse(current);
    editor.mark(current.issues);
    render(false);
  }, 250);
}

function renderList() {
  $('filesTitle').textContent = docs.length ? `${t('files')} (${docs.length})` : '';
  $('files').replaceChildren(...docs.map((d) => {
    const worst = d.issues.find((i) => i.level !== 'info')?.level ?? '';
    const pick = el('button', 'pick');
    pick.type = 'button';
    pick.title = d.path || d.name;
    const words = el('span');
    words.append(el('b', '', d.name), el('small', '', TYPES[d.type]));
    pick.append(el('i', 'track ' + worst), words, el('em', '', dirty(d) ? '•' : ''));
    pick.onclick = () => select(d);
    const x = el('button', 'close', '×');
    x.type = 'button';
    x.setAttribute('aria-label', `${t('close')}: ${d.name}`);
    x.onclick = () => close(d);
    const item = el('li', d === current ? 'current' : '');
    item.append(pick, x);
    return item;
  }));
}

const plural = (list, level) => list.filter((i) => i.level === level).length;

function renderInspector() {
  const d = current;
  const [errors, warns, notes] = ['error', 'warn', 'info'].map((l) => plural(d.issues, l));
  const level = errors ? 'error' : warns ? 'warn' : notes ? 'info' : '';
  $('summary').className = level;
  $('verdict').textContent = t(errors ? 'mustFix' : warns ? 'look' : notes ? 'fine' : 'clean');
  $('counts').textContent = d.issues.length ? [errors && count('errors', errors), warns && count('warnings', warns), notes && count('notes', notes)].filter(Boolean).join(', ') : t('cleanNote');
  $('issues').replaceChildren(...d.issues.map((i) => {
    const button = el('button', i.level);
    button.type = 'button';
    const number = el('b', '', i.line);
    number.title = t('line', i.line);
    button.setAttribute('aria-label', `${t('line', i.line)}: ${i.message}`);
    button.append(number, el('span', '', i.message));
    button.onclick = () => { if (mode !== 'edit') { mode = 'edit'; proposal = null; render(); } editor.goto(i.line); };
    const item = el('li');
    item.append(button);
    return item;
  }));
  const checked = !['html', 'css', 'javascript', 'typescript', 'python', 'sql', 'markdown', 'text'].includes(d.type);
  $('support').textContent = `${TYPES[d.type]}: ${canFormat(d.type) ? t(checked ? 'full' : 'formatOnly') : d.type === 'text' ? t('plain') : t('checkOnly')}`;
}

const changedLines = (a, b) => {
  const before = new Map();
  for (const l of a.split('\n')) before.set(l, (before.get(l) ?? 0) + 1);
  return b.split('\n').filter((l) => { const n = before.get(l); if (n) before.set(l, n - 1); return !n; }).length || Math.abs(a.split('\n').length - b.split('\n').length);
};

function renderCenter() {
  const d = current;
  const comparing = mode === 'compare';
  $('editor').hidden = comparing;
  $('merge').hidden = !comparing;
  $('review').hidden = !comparing;
  merge?.destroy();
  merge = null;
  if (!comparing) return;
  const [before, after] = proposal != null ? [d.text, proposal] : [d.saved, d.text];
  $('reviewTitle').textContent = proposal != null ? count('changes', changedLines(before, after)) : t(before === after ? 'same' : 'unsaved');
  $('reviewNote').textContent = proposal != null ? t('safe') : '';
  $('apply').hidden = proposal == null;
  $('discard').hidden = proposal == null;
  merge = createMerge($('merge'), before, after, d.type);
}

function render(center = true) {
  renderList();
  const d = current;
  document.body.classList.toggle('blank', !d);
  if (!d) return;
  $('name').textContent = d.name + (dirty(d) ? ' •' : '');
  $('path').textContent = d.path;
  $('type').value = d.type;
  $('format').disabled = !canFormat(d.type) || !d.text.trim();
  $('save').disabled = !!d.id && !dirty(d);
  for (const b of $('mode').children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('detected').textContent = t(d.by === 'you' ? 'byYou' : d.by === 'name' ? 'byName' : 'byContent', TYPES[d.type]);
  $('size').textContent = count('lines', d.text.replace(/\n$/, '').split('\n').length);
  $('eol').textContent = d.crlf ? 'CRLF' : 'LF';
  $('encoding').textContent = d.bom ? 'UTF-8 BOM' : 'UTF-8';
  renderInspector();
  if (center) renderCenter();
}

/** The examples say what they are and how much is wrong with them, from the real checker. */
function renderSamples() {
  $('samples').replaceChildren(...SAMPLES.map((s) => {
    const { type } = detect(s.name, s.text);
    const found = check(type, s.text, {}).filter((i) => i.level !== 'info').length;
    const b = el('button');
    b.type = 'button';
    b.append(el('i', found ? 'track' : 'track untidy'), el('code', '', s.name), el('span', '', TYPES[type]), el('b', '', found ? t('problems', found) : t('untidy')));
    b.onclick = () => select(addDoc({ name: s.name, text: s.text }));
    const item = el('li');
    item.append(b);
    return item;
  }));
}

function translate() {
  document.documentElement.lang = prefs.lang;
  if (prefs.theme) document.documentElement.dataset.theme = prefs.theme;
  else delete document.documentElement.dataset.theme;
  for (const n of document.querySelectorAll('[data-t]')) n.textContent = t(n.dataset.t);
  for (const n of document.querySelectorAll('[data-t-title]')) n.title = t(n.dataset.tTitle);
  for (const n of document.querySelectorAll('[data-t-label]')) n.setAttribute('aria-label', t(n.dataset.tLabel));
  for (const id of ['theme', 'lang', 'indent']) for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.dataset.v === String(prefs[id])));
  $('about').textContent = `${t('about', info.app)} ${info.backups ?? ''}`;
  renderSamples();
  for (const d of docs) analyse(d);
  if (current) editor.mark(current.issues);
  render();
}

/* ── wiring ── */
$('type').append(...Object.entries(TYPES).map(([value, label]) => Object.assign(el('option', '', label), { value })));
$('type').onchange = () => { current.type = $('type').value; current.by = 'you'; proposal = null; mode = 'edit'; editor.retype(current.type); analyse(current); editor.mark(current.issues); render(); };
$('open').onclick = openFiles;
$('folder').onclick = openFolder;
$('blank').onclick = newDoc;
for (const b of document.querySelectorAll('[data-do]')) b.onclick = b.dataset.do === 'open' ? openFiles : openFolder;
for (const id of ['pickFiles', 'pickFolder']) $(id).onchange = () => { openBlobs($(id).files).then(() => { $(id).value = ''; }); };
$('format').onclick = tidy;
$('save').onclick = () => { if (current && !current.id) { saving = current; saving.sent = current.text; } save(); };
$('copy').onclick = () => navigator.clipboard.writeText(current.text).then(() => toast(t('copied')));
$('mode').onclick = (e) => { const to = e.target.dataset.mode; if (!to) return; mode = to; proposal = null; render(); };
$('apply').onclick = () => { const text = proposal; mode = 'edit'; proposal = null; render(); editor.replace(text); editor.view.focus(); };
$('discard').onclick = () => { proposal = null; mode = 'edit'; render(); };
$('eol').onclick = () => { current.crlf = !current.crlf; analyse(current); editor.mark(current.issues); render(false); tellDirty(); };
$('gear').onclick = () => $('settings').showModal();
for (const id of ['theme', 'lang', 'indent']) {
  $(id).onclick = (e) => {
    if (e.target.dataset.v === undefined) return;
    prefs[id] = id === 'indent' ? +e.target.dataset.v : e.target.dataset.v;
    api('prefs', prefs).catch(() => {});
    translate();
  };
}
async function showUpdate() {
  const u = await api('update').catch(() => null);
  if (!u) return;
  $('updateLine').hidden = !u.possible;
  for (const b of $('update').children) b.setAttribute('aria-pressed', String((b.dataset.v === 'on') === u.on));
  if (u.ready && u.on) toast(t('updateReady', u.ready));
}
$('update').onclick = async (e) => { if (!e.target.dataset.v) return; await api('update', { on: e.target.dataset.v === 'on' }); showUpdate(); };
$('openBackups').onclick = () => api('backups', {});
$('site').onclick = () => api('site', {});

addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  const key = e.key.toLowerCase();
  const run = key === 'o' ? openFiles : key === 'n' ? newDoc : key === 's' ? () => $('save').disabled || $('save').click() : key === 'f' && e.shiftKey ? tidy : null;
  if (run) { e.preventDefault(); run(); }
});
let depth = 0;
addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { depth++; $('drop').hidden = false; } });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault(), true);
addEventListener('drop', (e) => {
  depth = 0;
  $('drop').hidden = true;
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  e.stopPropagation();
  openBlobs(e.dataTransfer.files);
}, true);

(async () => {
  translate();
  Object.assign(prefs, Object.fromEntries(Object.entries(await api('prefs')).filter(([, v]) => v !== null && v !== 0)));
  info = await api('info');
  translate();
  if (info.opened.length) await openIds(info.opened);
  await showUpdate();
  setTimeout(showUpdate, 45000);
  setInterval(() => api('ping', {}).catch(() => {}), 10000);
})();
