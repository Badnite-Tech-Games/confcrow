<p align="center"><img src="assets/confcrow.png" width="96" alt="Confcrow logo"></p>
<h1 align="center">Confcrow</h1>
<p align="center"><a href="https://github.com/Badnite-Tech-Games/confcrow/releases/latest"><img src="https://img.shields.io/github/v/release/Badnite-Tech-Games/confcrow?label=release" alt=""></a> <a href="https://github.com/Badnite-Tech-Games/confcrow/releases"><img src="https://img.shields.io/github/downloads/Badnite-Tech-Games/confcrow/total?label=downloads" alt=""></a> <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt=""></a> <a href="https://github.com/Badnite-Tech-Games/confcrow/releases/latest"><img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-555" alt=""></a> <a href="https://dotnet.microsoft.com"><img src="https://img.shields.io/badge/.NET-11-512BD4" alt=""></a></p>
<p align="center">Drop in a configuration file. Confcrow works out what it is, shows what is wrong and tidies it.<br>Free and open source, for Windows and Linux, by <a href="https://badnite.tech/software/">badnite.tech</a>. Everything stays on your computer.</p>
<p align="center"><a href="https://github.com/Badnite-Tech-Games/confcrow/releases/latest"><b>Download</b></a> · <a href="https://badnite.tech/software/#confcrow">Website</a> · <a href="README.tr.md">Türkçe</a></p>

![Confcrow](docs/screenshots/en/check.png)

## Features

**Recognise**
- Detects the type from the file name and the content; you can change it
- Open files, drop them, paste text or scan a whole folder

**Check**
- Mistakes explained in plain words, with the line they are on
- Risky settings, plain-text passwords and private keys pointed out
- Rules for netplan, Docker Compose, Kubernetes, nginx, Apache, sshd, systemd, fstab, hosts and crontab

**Tidy**
- YAML, JSON, TOML, XML, INI, .env, nginx, Apache, sshd, systemd, fstab, hosts, crontab, HTML, CSS, JavaScript, TypeScript, SQL and Markdown
- Side-by-side preview before anything changes
- Refuses to apply a result that would change the meaning

**Save safely**
- A backup of the previous version
- Keeps line endings and BOM
- Never overwrites a file that changed elsewhere

English and Turkish, light and dark.

## Screenshots
![](docs/screenshots/en/start.png)

| Tidy | Light |
|---|---|
| ![Preview](docs/screenshots/en/tidy.png) | ![Light](docs/screenshots/en/light.png) |

## Install
Get a package from [Releases](https://github.com/Badnite-Tech-Games/confcrow/releases/latest).

- **Windows:** run the setup, or unzip the portable version. The files are not code-signed, so Windows may ask: choose *More info*, then *Run anyway*.
- **Linux:** `sudo apt install ./confcrow_*_amd64.deb`, or unpack the portable archive.

## Supported files
| File | Check | Tidy |
|---|---|---|
| YAML, netplan, Docker Compose, Kubernetes | ✓ | ✓ |
| JSON, TOML, XML, INI, .env | ✓ | ✓ |
| nginx, Apache, sshd_config, systemd | ✓ | ✓ |
| fstab, hosts, crontab | ✓ | ✓ |
| Dockerfile, shell, CSV, log | ✓ | – |
| HTML, CSS, JavaScript, TypeScript, SQL, Markdown | – | ✓ |
| Anything else | – | – |

## Keyboard
| Keys | Action |
|---|---|
| Ctrl+O | Open |
| Ctrl+N | Empty page to paste into |
| Ctrl+Shift+F | Tidy |
| Ctrl+S | Save |
| Ctrl+F | Find |

## How it works
```
Your file  ──►  detect the type  ──►  check  ──►  tidy  ──►  compare meaning  ──►  preview  ──►  save with backup
```
A tidied result is parsed again and compared with the original. If the meaning differs, it is not offered.

## Automatic updates
An installed Windows copy checks the latest release when it starts, downloads the installer in the background, verifies its ECDSA P-256 signature and installs it when you close the app. Unsigned or altered files are never run. Portable and Linux packages are updated by hand.

## Built with
| Part | Language and tools |
|---|---|
| App core | C#, .NET 11, ASP.NET Core minimal API |
| Window | Photino.NET (WebView2 on Windows, WebKitGTK on Linux) |
| Engine and interface | JavaScript, HTML, CSS |
| Editor | CodeMirror 6 |
| Formatting and parsing | Prettier, yaml, smol-toml, sql-formatter, fast-xml-parser |
| Packages | esbuild, NSIS, Bash, PowerShell |

## Project layout
| Folder | Contents |
|---|---|
| `web/engine/` | Type detection, checks, formatters |
| `web/`, `ui/` | Interface |
| `src/` | Opening and saving files, updater, self-test |
| `tests/` | Engine tests |
| `packaging/` | Installer, .deb, signing, third-party licences |

## Build
Needs the .NET 11 SDK and Node.js.
```bash
npm ci && npm run build     # interface
dotnet run                  # start the app
npm test                    # engine tests
dotnet run -- --self-test   # file handling tests
bash packaging/build.sh     # all packages
```

## Privacy
Confcrow sends no data about you or your files. An installed Windows copy asks GitHub for a newer version when it starts; switch that off in Settings.

## Code signing policy
The Windows files are not code-signed yet. We intend to apply to the SignPath Foundation programme for free code signing of open-source projects.
Committers, reviewers and release approvers: owners of the [Badnite-Tech-Games](https://github.com/Badnite-Tech-Games) organisation.

## Licence
[MIT](LICENSE). Components: [THIRD-PARTY.md](packaging/THIRD-PARTY.md).
