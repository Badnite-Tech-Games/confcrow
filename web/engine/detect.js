/* What kind of file is this? The name decides when it can; otherwise the content does. */

export const TYPES = {
  yaml: 'YAML', netplan: 'Netplan', compose: 'Docker Compose', k8s: 'Kubernetes',
  json: 'JSON', toml: 'TOML', xml: 'XML', ini: 'INI / conf', env: '.env',
  nginx: 'nginx', apache: 'Apache', systemd: 'systemd unit', sshd: 'sshd_config',
  fstab: 'fstab', hosts: 'hosts', crontab: 'crontab', dockerfile: 'Dockerfile',
  shell: 'Shell script', python: 'Python', html: 'HTML', css: 'CSS', javascript: 'JavaScript',
  typescript: 'TypeScript', sql: 'SQL', markdown: 'Markdown', csv: 'CSV', log: 'Log', text: 'Text',
};

const BY_NAME = [
  [/^(docker-)?compose[\w.-]*\.ya?ml$/, 'compose'],
  [/^sshd_config$|^sshd_config\.d\//, 'sshd'],
  [/^ssh_config$/, 'sshd'],
  [/^fstab$/, 'fstab'],
  [/^hosts$/, 'hosts'],
  [/^crontab$|\.cron$/, 'crontab'],
  [/^(dockerfile|containerfile)(\..+)?$|\.dockerfile$/, 'dockerfile'],
  [/^\.env(\..+)?$|\.env$/, 'env'],
  [/\.(service|socket|timer|mount|automount|target|path|slice|netdev|network|link)$/, 'systemd'],
  [/^nginx\.conf$/, 'nginx'],
  [/^(httpd|apache2)\.conf$|^\.htaccess$/, 'apache'],
  [/\.json[c5]?$|^\.(babelrc|eslintrc|prettierrc)$/, 'json'],
  [/\.toml$/, 'toml'],
  [/\.(xml|svg|xsd|xsl|plist|csproj|config|rss)$/, 'xml'],
  [/\.(ini|cfg|properties|editorconfig|desktop)$|^\.gitconfig$|^my\.cnf$/, 'ini'],
  [/\.(sh|bash|zsh)$|^\.(bashrc|profile|bash_aliases|zshrc)$/, 'shell'],
  [/\.py$/, 'python'],
  [/\.html?$/, 'html'],
  [/\.(css|scss|less)$/, 'css'],
  [/\.(js|mjs|cjs)$/, 'javascript'],
  [/\.(ts|mts|cts)$/, 'typescript'],
  [/\.sql$/, 'sql'],
  [/\.(md|markdown)$/, 'markdown'],
  [/\.(csv|tsv)$/, 'csv'],
  [/\.log$|^(syslog|messages|auth\.log|dmesg)(\.\d+)?$/, 'log'],
];

/** Which flavour of YAML, judged by its keys. */
function yamlFlavour(text) {
  if (/^network:\s*$/m.test(text) && /^\s+(version|renderer|ethernets|wifis|bonds|bridges|vlans):/m.test(text)) return 'netplan';
  if (/^apiVersion:/m.test(text) && /^kind:/m.test(text)) return 'k8s';
  if (/^services:\s*$/m.test(text) && /^\s+(image|build|ports|container_name):/m.test(text)) return 'compose';
  return 'yaml';
}

function byContent(text) {
  const head = text.slice(0, 20000);
  const first = head.trimStart();
  if (/^#!.*\b(ba|z|da)?sh\b/.test(head)) return 'shell';
  if (/^#!.*\bpython/.test(head)) return 'python';
  if (/^\s*(<!doctype html|<html[\s>])/i.test(head)) return 'html';
  if (/^<\?xml|^<[\w:-]+(\s[^>]*)?>[\s\S]*<\/[\w:-]+>\s*$/.test(first) && !/^<(IfModule|VirtualHost|Directory)/.test(first)) return 'xml';
  if (/^\s*<(VirtualHost|Directory|IfModule|Location|FilesMatch)\b/m.test(head) || /^\s*(ServerRoot|DocumentRoot|LoadModule|ServerName)\s+\S/m.test(head)) return 'apache';
  if (/^[ \t]*(server|http|events|upstream[ \t]+\S+|location[ \t][^\n{]*)\s*\{/m.test(head)) return 'nginx';
  if (/^[{[]/.test(first)) {
    // "[Unit]" and "[section]" also open with a bracket
    if (!/^\[[^\]\n"{[]*\]\s*(\n|$)/.test(first)) return 'json';
  }
  if (/^\[(Unit|Service|Install|Timer|Socket|Mount)\]\s*$/m.test(head)) return 'systemd';
  if (/^\s*FROM\s+\S+/im.test(head) && /^\s*(RUN|COPY|CMD|ENTRYPOINT|WORKDIR)\s/m.test(head)) return 'dockerfile';
  if (/^(PermitRootLogin|PasswordAuthentication|Subsystem\s+sftp|ChallengeResponseAuthentication|KbdInteractiveAuthentication)\b/m.test(head)) return 'sshd';
  if (/^\s*(UUID=|LABEL=|\/dev\/)\S+\s+\S+\s+\S+\s+\S+/m.test(head)) return 'fstab';
  if (/^\s*(127\.0\.0\.1|::1)\s+localhost/m.test(head)) return 'hosts';
  if (/^\s*(@(reboot|daily|hourly|weekly|monthly)|([\d*/,-]+\s+){4}[\d*/,A-Za-z-]+)\s+\S+/m.test(head)) return 'crontab';
  if (/^\[\[?[^\]\n]+\]\]?\s*$/m.test(head)) {
    // TOML quotes its strings; INI does not
    return /^\s*[\w."-]+\s*=\s*("|'|\[|\{|true\b|false\b|\d{4}-)/m.test(head) || /^\[\[/m.test(head) ? 'toml' : 'ini';
  }
  if (/^\s*SELECT\s[\s\S]+\sFROM\s|^\s*(CREATE|ALTER)\s+TABLE\s|^\s*INSERT\s+INTO\s/im.test(head)) return 'sql';
  if (/^\s*(def |class |import \w+$|from \w+ import )/m.test(head)) return 'python';
  if (/^\s*(const|let|import .+ from|export (default|const|function)|function \w+\()/m.test(head)) return 'javascript';
  if (/^[^{}\n]+\{[ \t]*\n+([ \t]*[\w-]+[ \t]*:[^\n]+;[ \t]*\n+)+[ \t]*\}/m.test(head)) return 'css';
  if ((head.match(/^(\d{4}-\d\d-\d\d[ T]\d\d:\d\d|[A-Z][a-z]{2} [ \d]\d \d\d:\d\d:\d\d)/gm) ?? []).length >= 2) return 'log';
  if (/^#{1,4} \S/m.test(head) && /\n\s*\n/.test(head) && !/^[\w-]+:\s/m.test(head)) return 'markdown';
  if (/^---\s*$/m.test(head) || (head.match(/^\s*(- )?[\w."'/-]+:(\s|$)/gm) ?? []).length >= 2) return yamlFlavour(head);
  const lines = head.split('\n').filter((l) => l.trim()).slice(0, 20);
  const commas = (l) => l.split(',').length;
  if (lines.length > 2 && commas(lines[0]) > 2 && lines.every((l) => commas(l) === commas(lines[0]))) return 'csv';
  if (lines.length && lines.every((l) => /^\s*(#|(export\s+)?[A-Z_][A-Z0-9_]*=)/.test(l))) return 'env';
  if (lines.filter((l) => /^\s*[\w.-]+\s*=\s*\S/.test(l)).length >= 2) return 'ini';
  return 'text';
}

/** @returns {{type: string, by: 'name'|'content'}} */
export function detect(name, text) {
  const path = (name ?? '').replace(/\\/g, '/').toLowerCase();
  const base = path.split('/').pop();
  for (const [pattern, type] of BY_NAME) if (pattern.test(base)) return { type, by: 'name' };
  if (/\.ya?ml$/.test(base)) return { type: /\/netplan\//.test(path) ? 'netplan' : yamlFlavour(text), by: 'name' };
  if (/\/nginx\//.test(path)) return { type: 'nginx', by: 'name' };
  if (/\/apache2?\/|\/httpd\//.test(path)) return { type: 'apache', by: 'name' };
  const type = byContent(text);
  // a ".conf" is a settings file, however much a few of its lines look like YAML or TOML
  if (base.endsWith('.conf') && ['text', 'yaml', 'toml', 'markdown', 'python', 'javascript', 'csv', 'css', 'sql', 'env'].includes(type)) return { type: 'ini', by: 'name' };
  return { type, by: 'content' };
}
