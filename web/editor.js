/* The code editor and the side-by-side comparison. Colours come from the style sheet, so themes need no code. */
import { EditorView, lineNumbers, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, drawSelection, keymap } from '@codemirror/view';
import { EditorState, Compartment } from '@codemirror/state';
import { history, historyKeymap, defaultKeymap, indentWithTab } from '@codemirror/commands';
import { StreamLanguage, syntaxHighlighting, HighlightStyle, bracketMatching, indentOnInput, foldGutter, foldKeymap, indentUnit } from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { setDiagnostics, lintGutter } from '@codemirror/lint';
import { MergeView } from '@codemirror/merge';
import { tags } from '@lezer/highlight';
import { yaml } from '@codemirror/lang-yaml';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import { sql } from '@codemirror/lang-sql';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { nginx } from '@codemirror/legacy-modes/mode/nginx';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';

/** Column files: comments, numbers, quoted text and the first word of a line. */
const plainConfig = {
  token(stream) {
    const start = stream.sol();
    if (stream.eatSpace()) return null;
    if (stream.peek() === '#') { stream.skipToEnd(); return 'comment'; }
    if (stream.match(/^"[^"]*"|^'[^']*'/)) return 'string';
    if (stream.match(/^\d+(?=\s|$)/)) return 'number';
    stream.match(/^[^\s#]+/);
    return start ? 'keyword' : null;
  },
};

const stream = (mode) => () => StreamLanguage.define(mode);
const LANGUAGES = {
  yaml, netplan: yaml, compose: yaml, k8s: yaml, json, xml, html, css, javascript, sql, markdown, python,
  typescript: () => javascript({ typescript: true }),
  shell: stream(shell), nginx: stream(nginx), toml: stream(toml), dockerfile: stream(dockerFile),
  ini: stream(properties), env: stream(properties), systemd: stream(properties),
  sshd: stream(plainConfig), fstab: stream(plainConfig), hosts: stream(plainConfig), crontab: stream(plainConfig), apache: stream(plainConfig),
};
const language = (type) => LANGUAGES[type]?.() ?? [];

const colors = HighlightStyle.define([
  { tag: [tags.propertyName, tags.definition(tags.propertyName), tags.keyword, tags.tagName, tags.definitionKeyword], color: 'var(--key)' },
  { tag: [tags.string, tags.special(tags.string), tags.attributeValue], color: 'var(--string)' },
  { tag: [tags.number, tags.unit], color: 'var(--number)' },
  { tag: [tags.bool, tags.null, tags.atom, tags.attributeName, tags.typeName, tags.variableName], color: 'var(--atom)' },
  { tag: [tags.comment, tags.meta], color: 'var(--comment)', fontStyle: 'italic' },
  { tag: tags.heading, fontWeight: '700', color: 'var(--key)' },
]);

const look = EditorView.theme({
  '&': { backgroundColor: 'var(--bg)', color: 'var(--text)', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.65' },
  '.cm-content': { padding: '10px 0', caretColor: 'var(--focus)' },
  '.cm-gutters': { backgroundColor: 'var(--bg)', color: 'var(--muted)', border: 'none', paddingLeft: '4px' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--raised) 40%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--focus) 30%, transparent)' },
  '.cm-cursor': { borderLeftColor: 'var(--focus)', borderLeftWidth: '2px' },
  '.cm-tooltip': { backgroundColor: 'var(--raised)', color: 'var(--text)', border: '1px solid var(--edge)', borderRadius: '8px' },
  '.cm-panels': { backgroundColor: 'var(--surface)', color: 'var(--text)' },
  '.cm-collapsedLines': { background: 'var(--surface)', color: 'var(--muted)', padding: '4px 12px' },
  '.cm-changedLine, &.cm-merge-b .cm-changedLine': { backgroundColor: 'var(--add)' },
  '&.cm-merge-a .cm-changedLine, .cm-deletedChunk': { backgroundColor: 'var(--del)' },
  '.cm-changedText, &.cm-merge-b .cm-changedText': { background: 'var(--add)' },
  '&.cm-merge-a .cm-changedText': { background: 'var(--del)' },
});

const base = () => [lineNumbers(), highlightSpecialChars(), syntaxHighlighting(colors), look];

export function createEditor(parent, onChange) {
  const tongue = new Compartment();
  const view = new EditorView({ parent });
  return {
    view,
    /** One state per file, so each keeps its own undo history. */
    state: (text, type, indent) => EditorState.create({
      doc: text,
      extensions: [
        base(), history(), foldGutter(), drawSelection(), indentOnInput(), bracketMatching(), highlightActiveLine(), highlightActiveLineGutter(), highlightSelectionMatches(), lintGutter(),
        indentUnit.of(' '.repeat(indent)), tongue.of(language(type)),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap, indentWithTab]),
        EditorView.updateListener.of((u) => { if (u.docChanged) onChange(u.state.doc.toString()); }),
      ],
    }),
    show: (state) => view.setState(state),
    retype: (type) => view.dispatch({ effects: tongue.reconfigure(language(type)) }),
    replace: (text) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }),
    mark(issues) {
      const doc = view.state.doc;
      view.dispatch(setDiagnostics(view.state, issues.map((i) => {
        const line = doc.line(Math.min(Math.max(1, i.line), doc.lines));
        return { from: line.from + (line.text.length - line.text.trimStart().length), to: line.to, severity: i.level === 'warn' ? 'warning' : i.level, message: i.message };
      }).sort((a, b) => a.from - b.from)));
    },
    goto(number) {
      const line = view.state.doc.line(Math.min(Math.max(1, number), view.state.doc.lines));
      view.dispatch({ selection: { anchor: line.from, head: line.to }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
      view.focus();
    },
  };
}

export function createMerge(parent, before, after, type) {
  const side = (doc) => ({ doc, extensions: [base(), language(type), EditorView.editable.of(false), EditorState.readOnly.of(true)] });
  return new MergeView({ parent, a: side(before), b: side(after), highlightChanges: true, gutter: true, collapseUnchanged: { margin: 3, minSize: 8 } });
}
