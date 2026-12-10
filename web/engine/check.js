/* Finds mistakes and risky settings. Every finding has a line and a plain explanation in two languages. */
import { parseAllDocuments, LineCounter } from 'yaml';
import { parse as parseToml } from 'smol-toml';
import { XMLValidator } from 'fast-xml-parser';
import { braces, stripJson } from './format.js';

const YAMLS = ['yaml', 'netplan', 'compose', 'k8s'];
/** Files that Linux reads, where Windows line endings break things. */
const LINUX = ['netplan', 'systemd', 'sshd', 'fstab', 'hosts', 'crontab', 'shell', 'nginx', 'apache'];

/** Text from the file, made safe to put inside a pattern. */
const literal = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @returns {{line: number, level: 'error'|'warn'|'info', en: string, tr: string}[]} */
export function check(type, text, { crlf = false } = {}) {
  const found = [];
  const add = (line, level, en, tr) => found.push({ line, level, en, tr });
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (!text.trim()) return [];

  if (crlf && LINUX.includes(type)) add(1, type === 'shell' ? 'error' : 'warn', 'Windows line endings (CRLF). Linux expects LF.', 'Windows satır sonu (CRLF) var. Linux LF bekler.');
  lines.forEach((l, i) => {
    if (l.length > 2000) return; // minified or encoded data: the patterns below would crawl
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(l)) add(i + 1, 'warn', 'This file holds a private key. Do not share it.', 'Dosyada özel anahtar var. Kimseyle paylaşmayın.');
    else if (/^\s*(export\s+)?[\w.-]*(password|passwd|secret|token|api[_-]?key)[\w.-]*"?\s*[:=]\s*["']?(?!\$|\{|<|\*|""|''|null|true|false)[^\s"']{4,}/i.test(l) && !/^\s*[#;]/.test(l) && !/PasswordAuthentication|PermitEmptyPasswords/i.test(l)) {
      add(i + 1, 'info', 'Looks like a password or key written in plain text.', 'Düz metin parola ya da anahtar gibi görünüyor.');
    }
  });

  // a file can hold anything where a list or a name is expected: a rule that trips must not take the app with it
  try { (RULES[YAMLS.includes(type) ? 'yaml' : type])?.(lines, add, text.replace(/\r\n?/g, '\n'), type); } catch {
    add(1, 'warn', 'Parts of this file have an unexpected shape, so not everything was checked.', 'Dosyanın bazı yerleri beklenmedik biçimde; her şey denetlenemedi.');
  }
  const rank = { error: 0, warn: 1, info: 2 };
  return found.sort((a, b) => rank[a.level] - rank[b.level] || a.line - b.line).slice(0, 200);
}

/** Calls fn for every line that is not empty or a comment. */
const each = (lines, fn, comment = /^\s*(#|$)/) => lines.forEach((l, i) => { if (!comment.test(l)) fn(l.trim(), i + 1, l); });

function yamlRules(lines, add, text, type) {
  lines.forEach((l, i) => { if (/^ *\t/.test(l)) add(i + 1, 'error', 'Tab used for indentation. YAML allows spaces only.', 'Girinti için tab kullanılmış. YAML yalnız boşluk kabul eder.'); });
  const counter = new LineCounter();
  const docs = parseAllDocuments(text, { lineCounter: counter, merge: true });
  const errors = docs.flatMap((d) => d.errors);
  for (const e of errors.slice(0, 5)) {
    const line = counter.linePos(e.pos[0]).line;
    const short = e.message.split('\n')[0].replace(/ at line \d+.*$/, '');
    if (e.code === 'DUPLICATE_KEY') add(line, 'error', 'The same key appears twice.', 'Aynı anahtar iki kez yazılmış.');
    else add(line, 'error', short, `YAML okunamadı. Girintiyi ve iki noktaları kontrol edin. (${short})`);
  }
  each(lines, (l, n) => {
    if (/:\s+(yes|no|on|off)\s*(#.*)?$/i.test(l)) add(n, 'info', 'yes/no/on/off is read as a boolean by some tools. Write true/false, or quote it.', 'yes/no/on/off bazı araçlarda doğru/yanlış sayılır. true/false yazın ya da tırnak koyun.');
  });
  if (errors.length) return;
  let data;
  try { data = docs.map((d) => d.toJS({ maxAliasCount: 200 })); } catch { return; }
  const lineOf = (pattern) => Math.max(1, lines.findIndex((l) => pattern.test(l)) + 1);
  if (type === 'netplan') netplan(data[0], add, lines, lineOf);
  if (type === 'compose') compose(data[0], add, lines, lineOf);
  if (type === 'k8s') for (const d of data) k8s(d, add, lines, lineOf);
}

function netplan(data, add, lines, lineOf) {
  const net = data?.network;
  if (!net) return add(1, 'error', 'The top key must be "network:".', 'En üstte "network:" olmalı.');
  if (net.version !== 2) add(lineOf(/version:/), 'error', '"version: 2" is required.', '"version: 2" satırı zorunlu.');
  const KINDS = ['version', 'renderer', 'ethernets', 'wifis', 'bonds', 'bridges', 'vlans', 'tunnels', 'vrfs', 'modems', 'dummy-devices', 'virtual-ethernets', 'nm-devices'];
  for (const key of Object.keys(net)) if (!KINDS.includes(key)) add(lineOf(new RegExp(`^\\s+${literal(key)}:`)), 'error', `Unknown key "${key}".`, `Bilinmeyen anahtar: "${key}".`);
  lines.forEach((l, i) => {
    if (/^\s*gateway[46]:/.test(l)) add(i + 1, 'warn', 'gateway4/gateway6 are deprecated. Use "routes: - to: default, via: …".', 'gateway4/gateway6 kullanımdan kalktı. "routes: - to: default, via: …" yazın.');
  });
  for (const kind of KINDS.slice(2)) {
    for (const [name, device] of Object.entries(net[kind] ?? {})) {
      for (const address of device?.addresses ?? []) {
        const value = typeof address === 'string' ? address : Object.keys(address ?? {})[0];
        if (value && !/\/\d{1,3}$/.test(value)) add(lineOf(new RegExp(literal(value))), 'error', `Address ${value} needs a prefix, for example /24.`, `${value} adresine önek gerekli, örneğin /24.`);
      }
      if (device?.dhcp4 === true && device?.addresses?.length) add(lineOf(new RegExp(`^\\s+${literal(name)}:`)), 'info', `${name} has both DHCP and fixed addresses.`, `${name} hem DHCP hem sabit adres kullanıyor.`);
    }
  }
  add(1, 'info', 'Netplan files should be readable by root only: sudo chmod 600. Test with: sudo netplan try', 'Netplan dosyasını yalnız root okumalı: sudo chmod 600. Denemek için: sudo netplan try');
}

function compose(data, add, lines, lineOf) {
  if (data?.version !== undefined) add(lineOf(/^version:/), 'info', '"version:" is no longer needed.', '"version:" satırı artık gerekmiyor.');
  if (!data?.services) return add(1, 'error', 'No "services:" section.', '"services:" bölümü yok.');
  for (const [name, service] of Object.entries(data.services)) {
    const at = lineOf(new RegExp(`^\\s{1,4}${literal(name)}:`));
    if (!service?.image && !service?.build && !service?.extends) add(at, 'error', `Service "${name}" has no image or build.`, `"${name}" servisinde image ya da build yok.`);
    if (service?.image && !/@sha256:/.test(service.image) && /^[^:]+$|:latest$/.test(String(service.image).split('/').pop())) add(at, 'warn', `"${name}" uses the latest image. Pin a version.`, `"${name}" son sürüm (latest) imajı kullanıyor. Sürüm sabitleyin.`);
    if (service?.privileged === true) add(at, 'warn', `"${name}" runs privileged: it can control the whole host.`, `"${name}" privileged çalışıyor: tüm sunucuyu yönetebilir.`);
    if ((service?.volumes ?? []).some((v) => String(v?.source ?? v).startsWith('/var/run/docker.sock'))) add(at, 'warn', `"${name}" mounts the Docker socket: that is root on the host.`, `"${name}" Docker soketine erişiyor: sunucuda root yetkisi demektir.`);
    if (!service?.restart && !service?.deploy) add(at, 'info', `"${name}" has no restart policy.`, `"${name}" için yeniden başlatma kuralı (restart) yok.`);
  }
  lines.forEach((l, i) => { if (/^\s*-\s+\d+:\d+\s*(#.*)?$/.test(l)) add(i + 1, 'warn', 'Quote port mappings, for example "8080:80".', 'Port eşlemesini tırnak içine alın, örneğin "8080:80".'); });
}

function k8s(data, add, lines, lineOf) {
  if (!data) return;
  if (!data.apiVersion || !data.kind) add(1, 'error', 'apiVersion and kind are required.', 'apiVersion ve kind zorunlu.');
  if (!data.metadata?.name && !data.metadata?.generateName) add(lineOf(/^metadata:/), 'error', 'metadata.name is missing.', 'metadata.name eksik.');
  const spec = data.spec?.template?.spec ?? data.spec?.jobTemplate?.spec?.template?.spec ?? data.spec;
  for (const c of spec?.containers ?? []) {
    const at = lineOf(new RegExp(`name:\\s*["']?${literal(c.name)}`));
    if (/^[^:]+$|:latest$/.test(String(c.image ?? 'x:1').split('/').pop())) add(at, 'warn', `Container "${c.name}" uses the latest image.`, `"${c.name}" konteyneri latest imaj kullanıyor.`);
    if (c.securityContext?.privileged) add(at, 'warn', `Container "${c.name}" runs privileged.`, `"${c.name}" konteyneri privileged çalışıyor.`);
    if (!c.resources?.limits) add(at, 'info', `Container "${c.name}" has no resource limits.`, `"${c.name}" için kaynak sınırı yok.`);
  }
}

const SSH_KEYS = new Set(('acceptenv addkeystoagent addressfamily allowagentforwarding allowgroups allowstreamlocalforwarding allowtcpforwarding allowusers authenticationmethods authorizedkeyscommand authorizedkeyscommanduser authorizedkeysfile authorizedprincipalscommand authorizedprincipalscommanduser authorizedprincipalsfile banner casignaturealgorithms challengeresponseauthentication chrootdirectory ciphers clientalivecountmax clientaliveinterval compression denygroups denyusers disableforwarding exposeauthinfo fingerprinthash forcecommand gatewayports gssapiauthentication gssapicleanupcredentials gssapikeyexchange gssapistrictacceptorcheck hostbasedacceptedalgorithms hostbasedacceptedkeytypes hostbasedauthentication hostbasedusesnamefrompacketonly hostcertificate hostkey hostkeyagent hostkeyalgorithms ignorerhosts ignoreuserknownhosts include ipqos kbdinteractiveauthentication kerberosauthentication kerberosgetafstoken kerberosorlocalpasswd kerberosticketcleanup kexalgorithms listenaddress logingracetime loglevel logverbose macs match maxauthtries maxsessions maxstartups modulifile passwordauthentication permitemptypasswords permitlisten permitopen permitrootlogin permittty permittunnel permituserenvironment permituserrc persourcemaxstartups persourcenetblocksize persourcepenalties pidfile port printlastlog printmotd protocol pubkeyacceptedalgorithms pubkeyacceptedkeytypes pubkeyauthentication rekeylimit requiredrsasize revokedkeys securitykeyprovider setenv streamlocalbindmask streamlocalbindunlink strictmodes subsystem syslogfacility tcpkeepalive trustedusercakeys usedns usepam versionaddendum x11displayoffset x11forwarding x11uselocalhost xauthlocation ' +
  // client side
  'host hostname user identityfile identitiesonly forwardagent forwardx11 localforward remoteforward dynamicforward proxyjump proxycommand serveraliveinterval serveralivecountmax stricthostkeychecking userknownhostsfile controlmaster controlpath controlpersist connecttimeout requesttty sendenv hashknownhosts preferredauthentications').split(' '));

const RULES = {
  yaml: yamlRules,

  json(lines, add, text) {
    try { JSON.parse(text); return; } catch { /* comments or a real mistake */ }
    try {
      JSON.parse(stripJson(text));
      add(1, 'info', 'Has comments or trailing commas: fine for JSONC, not for plain JSON.', 'Yorum ya da fazladan virgül var: JSONC için uygun, düz JSON için değil.');
    } catch (e) {
      // the position in the message belongs to the stripped text, whose lines match the original closely
      const at = /line (\d+)/.exec(e.message)?.[1] ?? (/position (\d+)/.exec(e.message) ? stripJson(text).slice(0, +/position (\d+)/.exec(e.message)[1]).split('\n').length : lines.length);
      add(+at, 'error', 'Invalid JSON: check for a missing comma, quote or bracket.', 'JSON hatalı: eksik virgül, tırnak ya da parantez olabilir.');
    }
  },

  toml(lines, add, text) {
    try { parseToml(text); } catch (e) {
      const short = String(e.message).split('\n')[0].replace('Invalid TOML document: ', '');
      add(e.line ?? 1, 'error', short, `TOML okunamadı. (${short})`);
    }
  },

  xml(lines, add, text) {
    const result = XMLValidator.validate(text, { allowBooleanAttributes: false });
    if (result !== true) add(result.err.line, 'error', result.err.msg, `XML hatalı: etiketleri kontrol edin. (${result.err.msg})`);
  },

  ini(lines, add) {
    let section = '';
    const seen = new Set();
    each(lines, (l, n, raw) => {
      if (/^\[.*\]$/.test(l)) { section = l; return; }
      if (l.startsWith('[')) return add(n, 'error', 'Section header is not closed with ].', 'Bölüm başlığı ] ile kapanmamış.');
      const m = /^([^=:]+?)\s*[=:]/.exec(l);
      if (!m) { if (!/^\s/.test(raw)) add(n, 'info', 'Line has no "=".', 'Satırda "=" yok.'); return; }
      const key = `${section}\n${m[1]}`;
      if (seen.has(key) && !m[1].endsWith('[]')) add(n, 'warn', `"${m[1]}" is set twice in this section.`, `"${m[1]}" bu bölümde iki kez yazılmış.`);
      seen.add(key);
    }, /^\s*([#;]|$)/);
  },

  env(lines, add) {
    const seen = new Set();
    each(lines, (l, n) => {
      const m = /^(?:export\s+)?([A-Za-z_]\w*)(\s*)=(\s*)(.*)$/.exec(l);
      if (!m) return add(n, 'error', 'Expected NAME=value.', 'AD=değer biçimi bekleniyor.');
      if (m[2] || m[3]) add(n, 'warn', 'No spaces around "=".', '"=" çevresinde boşluk olmamalı.');
      if (/\s/.test(m[4]) && !/^["']/.test(m[4])) add(n, 'warn', 'A value with spaces needs quotes.', 'Boşluk içeren değer tırnak ister.');
      if (seen.has(m[1])) add(n, 'warn', `${m[1]} is defined twice; the last one wins.`, `${m[1]} iki kez tanımlı; sonuncusu geçerli.`);
      seen.add(m[1]);
    });
  },

  nginx(lines, add) {
    let depth = 0;
    let quoted = '';
    const codes = lines.map((l) => braces(l).code);
    const following = []; // for every line, the next one that holds something
    for (let i = codes.length - 1, next = '}'; i >= 0; i--) { following[i] = next; if (codes[i]) next = codes[i]; }
    lines.forEach((line, i) => {
      const n = i + 1;
      if (quoted) { if ((line.replace(/\\./g, '').split(quoted).length - 1) % 2) quoted = ''; return; }
      const b = braces(line);
      depth += b.open - b.close;
      if (depth < 0) { add(n, 'error', 'Extra "}".', 'Fazladan "}" var.'); depth = 0; }
      quoted = b.unclosed;
      const code = b.code;
      // a directive ends with ; or opens a block; a long one may go on in the next line
      const next = following[i];
      if (code && !b.unclosed && !/[;{}]$/.test(code) && /^[a-z_]+\s+\S/.test(code) && /^(}|[a-z_]+(\s[^;]*)?[;{]$)/.test(next) && !next.startsWith('"')) {
        add(n, 'error', 'Missing ";" at the end of the line.', 'Satır sonunda ";" eksik.');
      }
      if (/^server_tokens\s+on\b/.test(code)) add(n, 'warn', 'server_tokens on shows the nginx version to visitors.', 'server_tokens on, nginx sürümünü ziyaretçiye gösterir.');
      if (/^ssl_protocols\b.*\b(SSLv\d|TLSv1(\.1)?)(\s|;)/.test(code)) add(n, 'warn', 'Old protocol. Keep only TLSv1.2 and TLSv1.3.', 'Eski protokol. Yalnız TLSv1.2 ve TLSv1.3 bırakın.');
      if (/^autoindex\s+on\b/.test(code)) add(n, 'warn', 'autoindex on lists the folder contents to anyone.', 'autoindex on klasör içeriğini herkese listeler.');
    });
    if (depth > 0) add(lines.length, 'error', `${depth} block(s) not closed with "}".`, `${depth} blok "}" ile kapanmamış.`);
  },

  apache(lines, add) {
    const open = [];
    each(lines, (l, n) => {
      const end = /^<\/(\w+)/.exec(l);
      const start = /^<(\w+)[^>]*>$/.exec(l);
      if (end) {
        if (open.at(-1)?.name.toLowerCase() === end[1].toLowerCase()) open.pop();
        else add(n, 'error', `</${end[1]}> closes nothing.`, `</${end[1]}> bir şeyi kapatmıyor.`);
      } else if (start) open.push({ name: start[1], n });
      if (/^Options\b.*(?<!-)\bIndexes\b/i.test(l)) add(n, 'warn', 'Options Indexes lists the folder contents to anyone.', 'Options Indexes klasör içeriğini herkese listeler.');
      if (/^ServerTokens\s+(Full|OS)/i.test(l)) add(n, 'warn', 'ServerTokens shows version details. Use Prod.', 'ServerTokens sürüm bilgisini gösterir. Prod kullanın.');
    });
    for (const s of open) add(s.n, 'error', `<${s.name}> is never closed.`, `<${s.name}> hiç kapatılmamış.`);
  },

  systemd(lines, add, text, type) {
    let section = '';
    let continued = false;
    const keys = new Set();
    each(lines, (l, n) => {
      if (continued) { continued = l.endsWith('\\'); return; }
      continued = l.endsWith('\\');
      const head = /^\[(.+)\]$/.exec(l);
      if (head) {
        section = head[1];
        if (!/^(Unit|Service|Install|Timer|Socket|Mount|Automount|Path|Slice|Swap|Scope|Match|NetDev|Network|Link|Address|Route|DHCPv4|VLAN|Bridge|X-.+)$/.test(section)) add(n, 'warn', `Unknown section [${section}]. Names are case sensitive.`, `Bilinmeyen bölüm [${section}]. Büyük/küçük harf önemli.`);
        return;
      }
      const m = /^([\w-]+)\s*=\s*(.*)$/.exec(l);
      if (!m) return add(n, 'error', 'Expected Key=value.', 'Anahtar=değer biçimi bekleniyor.');
      if (!section) add(n, 'error', 'Setting before the first [Section].', 'İlk [Bölüm] başlığından önce ayar var.');
      keys.add(`${section}.${m[1]}`);
      if (m[1] === 'ExecStart' && m[2] && !/^[-@:+!]*(\/|%|\$)/.test(m[2])) add(n, 'info', 'Give ExecStart a full path.', 'ExecStart için tam yol yazın.');
    }, /^\s*([#;]|$)/);
    if (/^\[Service\]/m.test(text)) {
      if (!keys.has('Service.ExecStart') && !/Type\s*=\s*oneshot/.test(text)) add(1, 'error', '[Service] has no ExecStart.', '[Service] bölümünde ExecStart yok.');
      if (!keys.has('Service.User') && !keys.has('Service.DynamicUser')) add(1, 'info', 'No User=: the service runs as root.', 'User= yok: servis root olarak çalışır.');
      if (!/^\[Install\]/m.test(text)) add(1, 'info', 'No [Install] section: "systemctl enable" will not work.', '[Install] bölümü yok: "systemctl enable" çalışmaz.');
    }
  },

  sshd(lines, add) {
    const seen = new Map();
    let inside = false;
    each(lines, (l, n) => {
      const [, key, value = ''] = /^([^\s=]+)(?:\s*=\s*|\s+)?(.*)$/.exec(l);
      const name = key.toLowerCase();
      if (!SSH_KEYS.has(name)) return add(n, 'error', `Unknown option "${key}". sshd will not start.`, `Bilinmeyen ayar "${key}". sshd bu yüzden açılmaz.`);
      if (name === 'match' || name === 'host') { inside = true; return; }
      const repeats = ['hostkey', 'port', 'listenaddress', 'subsystem', 'acceptenv', 'allowusers', 'allowgroups', 'denyusers', 'denygroups', 'include', 'identityfile', 'localforward', 'remoteforward', 'setenv', 'sendenv'];
      if (!inside && seen.has(name) && !repeats.includes(name)) add(n, 'warn', `${key} was already set on line ${seen.get(name)}; the first one wins.`, `${key} ${seen.get(name)}. satırda da var; ilki geçerli.`);
      seen.set(name, n);
      const v = value.replace(/\s#.*/, '').trim().toLowerCase();
      if (name === 'permitrootlogin' && v === 'yes') add(n, 'warn', 'Root can log in with a password. Use "prohibit-password" or "no".', 'Root parolayla girebiliyor. "prohibit-password" ya da "no" yapın.');
      if (name === 'passwordauthentication' && v === 'yes') add(n, 'info', 'Password logins are open. Keys are safer.', 'Parolayla giriş açık. Anahtar kullanmak daha güvenli.');
      if (name === 'permitemptypasswords' && v === 'yes') add(n, 'error', 'Accounts with empty passwords can log in.', 'Boş parolalı hesaplar giriş yapabilir.');
      if (name === 'protocol' && v.includes('1')) add(n, 'error', 'SSH protocol 1 is broken.', 'SSH 1 protokolü güvensiz.');
      if (name === 'x11forwarding' && v === 'yes') add(n, 'info', 'Turn X11Forwarding off if you do not need it.', 'Gerekmiyorsa X11Forwarding kapatın.');
    });
  },

  fstab(lines, add) {
    const mounts = new Map();
    each(lines, (l, n) => {
      const f = l.split(/\s+/);
      if (f.length < 4 || (f.length > 6 && !f[6].startsWith('#'))) return add(n, 'error', 'Needs 4 to 6 fields: device, mount point, type, options, dump, pass.', '4–6 alan gerekli: aygıt, bağlama noktası, tür, seçenekler, dump, pass.');
      const [device, point, fs, options, dump = '0', pass = '0'] = f;
      if (!point.startsWith('/') && point !== 'none' && point !== 'swap') add(n, 'error', `Mount point "${point}" must start with /.`, `Bağlama noktası "${point}" / ile başlamalı.`);
      if (!/^\d+$/.test(dump) || !/^\d+$/.test(pass)) add(n, 'error', 'The last two fields must be numbers.', 'Son iki alan sayı olmalı.');
      if (mounts.has(point) && point.startsWith('/')) add(n, 'error', `${point} is already mounted on line ${mounts.get(point)}.`, `${point} zaten ${mounts.get(point)}. satırda bağlanıyor.`);
      mounts.set(point, n);
      if (/^\/dev\/(sd|hd|vd|nvme)/.test(device)) add(n, 'warn', 'Device names can change after a reboot. Use UUID= (see: blkid).', 'Aygıt adı yeniden başlatınca değişebilir. UUID= kullanın (bkz. blkid).');
      if (/^(nfs4?|cifs|smbfs)$/.test(fs) && !options.includes('_netdev')) add(n, 'warn', 'Add _netdev so boot waits for the network.', 'Açılışın ağı beklemesi için _netdev ekleyin.');
      if (point !== '/' && point.startsWith('/') && !/nofail|noauto/.test(options) && !/^(swap|proc|sysfs|tmpfs|devpts)$/.test(fs) && !/^\/(boot|usr|var|home|tmp)(\/efi)?$/.test(point)) add(n, 'info', 'Add nofail so a missing disk does not stop the boot.', 'Disk yoksa açılış durmasın diye nofail ekleyin.');
    });
    add(1, 'info', 'Before rebooting, test with: sudo mount -a', 'Yeniden başlatmadan önce deneyin: sudo mount -a');
  },

  hosts(lines, add) {
    each(lines, (l, n) => {
      const [ip, ...names] = l.replace(/#.*/, '').trim().split(/\s+/);
      const v4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every((p) => +p < 256);
      if (!v4 && !/^[0-9a-f]*:[0-9a-f:]*(%\w+)?$/i.test(ip)) add(n, 'error', `"${ip}" is not an IP address.`, `"${ip}" bir IP adresi değil.`);
      else if (!names.length) add(n, 'error', 'No host name after the address.', 'Adresten sonra host adı yok.');
    });
  },

  crontab(lines, add) {
    const RANGES = [[0, 59, 'minute', 'dakika'], [0, 23, 'hour', 'saat'], [1, 31, 'day', 'gün'], [1, 12, 'month', 'ay'], [0, 7, 'weekday', 'haftanın günü']];
    each(lines, (l, n) => {
      if (/^[A-Za-z_]\w*\s*=/.test(l)) return;
      let command;
      if (l.startsWith('@')) {
        if (!/^@(reboot|yearly|annually|monthly|weekly|daily|midnight|hourly)\s/.test(l)) add(n, 'error', 'Unknown @ shortcut.', 'Bilinmeyen @ kısaltması.');
        command = l.split(/\s+/).slice(1).join(' ');
      } else {
        const f = l.split(/\s+/);
        if (f.length < 6) return add(n, 'error', 'Needs five time fields and a command.', 'Beş zaman alanı ve bir komut gerekli.');
        RANGES.forEach(([min, max, en, tr], i) => {
          const numbers = f[i].replace(/\/\d+/g, '').match(/\d+/g) ?? [];
          if (!/^[\d*/,A-Za-z-]+$/.test(f[i]) || numbers.some((v) => +v < min || +v > max)) add(n, 'error', `Bad ${en} "${f[i]}" (${min}-${max}).`, `Hatalı ${tr} "${f[i]}" (${min}-${max}).`);
        });
        if (f[0] === '*' && f[1] !== '*') add(n, 'warn', 'Runs every minute during that hour. Did you mean minute 0?', 'O saat boyunca her dakika çalışır. 0. dakikayı mı kastettiniz?');
        command = f.slice(5).join(' ');
      }
      if (/(^|[^\\])%/.test(command)) add(n, 'warn', 'In crontab "%" means a new line. Write \\%.', 'Crontab içinde "%" satır sonu demektir. \\% yazın.');
    });
  },

  dockerfile(lines, add, text) {
    const KNOWN = /^(FROM|RUN|CMD|LABEL|MAINTAINER|EXPOSE|ENV|ADD|COPY|ENTRYPOINT|VOLUME|USER|WORKDIR|ARG|ONBUILD|STOPSIGNAL|HEALTHCHECK|SHELL)\b/i;
    let continued = false;
    let heredoc = '';
    each(lines, (l, n) => {
      if (heredoc) { if (l === heredoc) heredoc = ''; return; }
      const was = continued;
      continued = l.endsWith('\\');
      heredoc = /<<-?["']?(\w+)/.exec(l)?.[1] ?? '';
      if (was) return;
      if (!KNOWN.test(l)) return add(n, 'error', `Unknown instruction "${l.split(/\s/)[0]}".`, `Bilinmeyen komut "${l.split(/\s/)[0]}".`);
      const from = /^FROM\s+(?:--\S+\s+)?(\S+)/i.exec(l);
      if (from && from[1] !== 'scratch' && !from[1].includes('$') && !from[1].includes('@') && /^[^:]+$|:latest$/.test(from[1].split('/').pop())) add(n, 'warn', 'Pin the base image to a version.', 'Temel imaj sürümünü sabitleyin.');
      if (/^ADD\s+https?:/i.test(l)) add(n, 'warn', 'ADD from a URL is not verified. Download and check it in RUN.', 'URL’den ADD doğrulanmaz. RUN içinde indirip kontrol edin.');
    });
    if (!/^\s*FROM\s/im.test(text)) add(1, 'error', 'No FROM instruction.', 'FROM komutu yok.');
    else if (!/^\s*USER\s/im.test(text)) add(1, 'info', 'No USER: the container runs as root.', 'USER yok: konteyner root olarak çalışır.');
  },

  shell(lines, add) {
    if (!lines[0].startsWith('#!')) add(1, 'info', 'No shebang line such as #!/usr/bin/env bash.', '#!/usr/bin/env bash gibi bir ilk satır yok.');
    each(lines, (l, n) => {
      if (/\brm\s+-[a-eg-qs-z]*[rf][a-z]*\s+[^"']*\$\{?\w/.test(l)) add(n, 'warn', 'Quote the variable in rm; an empty value can delete the wrong thing.', 'rm içindeki değişkeni tırnağa alın; boş kalırsa yanlış yeri siler.');
      if (/\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba)?sh\b/.test(l)) add(n, 'warn', 'Runs a downloaded script without reading it.', 'İndirilen betiği okumadan çalıştırıyor.');
      if (/\bchmod\s+(-R\s+)?777\b/.test(l)) add(n, 'warn', 'chmod 777 lets everyone change these files.', 'chmod 777 herkese değiştirme izni verir.');
    });
  },

  csv(lines, add) {
    const separator = (lines[0].match(/\t/g)?.length ?? 0) > 0 ? '\t' : (lines[0].split(';').length > lines[0].split(',').length ? ';' : ',');
    const count = (l) => l.replace(/"(?:""|[^"])*"/g, 'q').split(separator).length;
    const expected = count(lines[0]);
    // a quoted field may run over several lines
    if (lines.join('\n').split('"').length % 2 === 0) return add(1, 'error', 'A quote is never closed.', 'Kapanmayan tırnak var.');
    if (lines.some((l) => (l.split('"').length - 1) % 2)) return;
    lines.forEach((l, i) => { if (l && count(l) !== expected) add(i + 1, 'warn', `${count(l)} columns, the first line has ${expected}.`, `${count(l)} sütun var, ilk satırda ${expected}.`); });
  },

  log(lines, add) {
    lines.forEach((l, i) => {
      if (/\b(FATAL|CRITICAL|CRIT|PANIC|EMERG)\b|\bsegfault\b|Out of memory/i.test(l)) add(i + 1, 'error', l.slice(0, 160), l.slice(0, 160));
      else if (/\b(ERROR|ERR|FAILED|FAILURE)\b|\berror:/i.test(l)) add(i + 1, 'warn', l.slice(0, 160), l.slice(0, 160));
    });
  },
};
