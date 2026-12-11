import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, TYPES } from '../web/engine/detect.js';
import { format, canFormat, sameMeaning } from '../web/engine/format.js';
import { check } from '../web/engine/check.js';
import { SAMPLES } from '../web/engine/samples.js';

const type = (name, text = '') => detect(name, text).type;
const levels = (t, text, level = 'error') => check(t, text).filter((i) => i.level === level);

test('detects by name', () => {
  for (const [name, expected] of [['/etc/netplan/01.yaml', 'netplan'], ['compose.yaml', 'compose'], ['sshd_config', 'sshd'], ['fstab', 'fstab'], ['nginx.conf', 'nginx'],
    ['/etc/nginx/sites-enabled/default', 'nginx'], ['app.service', 'systemd'], ['.env.local', 'env'], ['Dockerfile', 'dockerfile'], ['a.toml', 'toml'], ['x.unknown', 'text'], ['x.conf', 'ini']]) {
    assert.equal(type(name), expected, name);
  }
});

test('detects by content', () => {
  for (const [text, expected] of [
    ['{"a": 1}', 'json'], ['[Unit]\nDescription=x\n[Service]\nExecStart=/bin/x\n', 'systemd'], ['server {\n  listen 80;\n}\n', 'nginx'],
    ['apiVersion: v1\nkind: Pod\nmetadata:\n  name: x\n', 'k8s'], ['network:\n  version: 2\n', 'netplan'], ['services:\n  a:\n    image: x\n', 'compose'],
    ['PermitRootLogin no\nPort 22\n', 'sshd'], ['UUID=ab / ext4 defaults 0 1\n', 'fstab'], ['#!/bin/bash\necho\n', 'shell'], ['<VirtualHost *:80>\n</VirtualHost>\n', 'apache'],
    ['<?xml version="1.0"?><a><b/></a>', 'xml'], ['[server]\nname = "x"\n', 'toml'], ['[server]\nname = x\n', 'ini'], ['SELECT a FROM b;', 'sql'], ['just some words', 'text'],
  ]) assert.equal(type('unnamed', text), expected, text);
  assert.equal(type('debconf.conf', 'Name: a\nDriver: b\n'), 'ini');
  assert.equal(type('mke2fs.conf', '[defaults]\n\tbase = {\n\t}\n'), 'ini');
  assert.ok(Object.keys(TYPES).length > 20);
});

test('formats every sample without changing its meaning', async () => {
  for (const s of SAMPLES) {
    const t = type(s.name, s.text);
    const out = await format(t, s.text);
    assert.ok(sameMeaning(t, s.text, out), s.name);
    assert.equal(await format(t, out), out, `${s.name} is stable`);
  }
});

test('own formatters', async () => {
  assert.equal(await format('nginx', 'server {\nlisten 80;\n   location / {\nreturn 200 "{x}"; # }\n}\n}\n'), 'server {\n  listen 80;\n  location / {\n    return 200 "{x}"; # }\n  }\n}\n');
  assert.equal(await format('fstab', '/dev/a / ext4 defaults 0 1\nUUID=bb /home ext4 defaults,noatime 0 2\n'), '/dev/a   /      ext4  defaults          0  1\nUUID=bb  /home  ext4  defaults,noatime  0  2\n');
  assert.equal(await format('systemd', '[Service]\nExecStart = /bin/a --x=1\n[Install]\nWantedBy=multi-user.target\n'), '[Service]\nExecStart=/bin/a --x=1\n\n[Install]\nWantedBy=multi-user.target\n');
  assert.equal(await format('sshd', 'Port=22\n   Match User a\nX11Forwarding no\n'), 'Port 22\nMatch User a\n  X11Forwarding no\n');
  assert.equal(await format('xml', '<a><b x="1">t t</b><c/><!-- n --></a>'), '<a>\n  <b x="1">t t</b>\n  <c/>\n  <!-- n -->\n</a>\n');
  assert.equal(await format('toml', 'a=1\ns="""\n  keep   \n"""\n[t]\nb  =  "x = y"\n'), 'a = 1\ns = """\n  keep   \n"""\n\n[t]\nb = "x = y"\n');
  assert.equal(await format('apache', '<VirtualHost *:80>\nServerName a\n</VirtualHost>\n'), '<VirtualHost *:80>\n  ServerName a\n</VirtualHost>\n');
  assert.match(await format('yaml', '# keep me\na:   1\n'), /# keep me\na: 1/);
  assert.match(await format('sql', 'select a from b where c=1'), /SELECT[\s\S]+FROM/);
});

test('refuses what it cannot read, and offers no formatting where it is not safe', async () => {
  await assert.rejects(format('yaml', 'a: [1'));
  await assert.rejects(format('json', '{'));
  for (const t of ['shell', 'python', 'dockerfile', 'csv', 'log', 'text']) assert.equal(canFormat(t), false, t);
});

test('finds mistakes', () => {
  const netplan = check('netplan', SAMPLES[0].text);
  assert.ok(netplan.some((i) => i.level === 'error' && i.line === 8), 'address without prefix');
  assert.ok(netplan.some((i) => i.level === 'warn' && i.line === 9), 'gateway4');
  assert.ok(check('nginx', SAMPLES[1].text).some((i) => i.level === 'error' && i.line === 6), 'missing semicolon');
  assert.equal(levels('nginx', 'server {\n  listen 80;\n}\n').length, 0);
  assert.equal(levels('nginx', 'log_format a \'$x\'\n  \'$y\';\nmap $a $b {\n  default 0;\n}\n').length, 0);
  assert.ok(check('sshd', SAMPLES[2].text).some((i) => i.line === 5 && i.level === 'warn'), 'duplicate option');
  assert.equal(levels('sshd', 'PermitRootLogn no\n').length, 1);
  assert.equal(levels('fstab', 'UUID=a / ext4\n').length, 1);
  assert.equal(levels('yaml', 'a: 1\na: 2\n')[0].line, 2);
  assert.equal(levels('json', '{\n"a": 1\n"b": 2\n}')[0].line, 3);
  assert.equal(levels('toml', 'a = \n').length, 1);
  assert.equal(levels('xml', '<a><b></a>').length, 1);
  assert.equal(levels('crontab', '99 * * * * x\n').length, 1);
  assert.equal(levels('crontab', '*/5 1-3 * * mon-fri /bin/x\n@daily /bin/y\n').length, 0);
  assert.equal(levels('hosts', '999.1.1.1 a\n').length, 1);
  assert.equal(levels('systemd', '[Service]\nUser=a\n').length, 1);
  assert.ok(check('shell', '#!/bin/sh\n', { crlf: true }).some((i) => i.level === 'error'));
  assert.deepEqual(check('yaml', ''), []);
});

test('every finding is explained in both languages and points at a real line', () => {
  for (const s of SAMPLES) {
    for (const i of check(type(s.name, s.text), s.text)) {
      assert.ok(i.en && i.tr, s.name);
      assert.ok(i.line >= 1 && i.line <= s.text.split('\n').length, `${s.name}:${i.line}`);
    }
  }
});

test('odd files do not crash or stall the checker', () => {
  for (const [type, text] of [
    ['compose', 'services:\n  "a(":\n    volumes: 5\n'], ['netplan', 'network:\n  version: 2\n  ethernets:\n    "e(0":\n      addresses: 7\n'],
    ['k8s', 'apiVersion: v1\nkind: Pod\nmetadata: {name: x}\nspec: {containers: 3}\n'],
  ]) assert.ok(Array.isArray(check(type, text)), type);
  const began = Date.now();
  check('nginx', 'listen 80;\n'.repeat(20000));
  check('ini', 'password'.repeat(100000));
  assert.ok(Date.now() - began < 3000, 'large files stay quick');
});

test('tidying never changes what a file says', async () => {
  await assert.rejects(format('xml', '<p>Hello <b>big</b> world</p>'), /meaning/);
  assert.equal(await format('xml', '<a><b>x y</b></a>'), '<a>\n  <b>x y</b>\n</a>\n');
  assert.match(await format('crontab', '0 1 * * * echo "a  b" c\n'), /echo "a  b" c/);
  assert.equal(await format('nginx', 'x "one\n   two";\n  y 1;\n'), 'x "one\n   two";\ny 1;\n');
  // trailing blanks and empty lines inside a string are part of it
  assert.equal(await format('nginx', "  return 200 'a   \n\n\n\nb';\n"), "return 200 'a   \n\n\n\nb';\n");
});

test('hostile input stays quick, and broken input is not rewritten', async () => {
  const began = Date.now();
  detect('x', 'a{\n' + 'a:1;\n\n'.repeat(40) + '!');
  detect('x', 'location' + ' '.repeat(19000));
  check('nginx', 'listen 80\na' + ' '.repeat(50000) + 'x\n');
  check('shell', 'rm -' + 'r'.repeat(50000));
  assert.ok(Date.now() - began < 5000);
  await assert.rejects(format('xml', '<a><b</a>'), /meaning/);
  await assert.rejects(format('env', 'A="one\n b = c\n"\n'), /meaning/);
  assert.ok(check('sshd', 'PermitRootLogin yes # temporary\n').some((f) => f.level === 'warn'));
});

