<p align="center"><img src="assets/confcrow.png" width="96" alt="Confcrow logosu"></p>
<h1 align="center">Confcrow</h1>
<p align="center"><a href="https://github.com/Badnite-Tech-Games/confcrow/releases/latest"><img src="https://img.shields.io/github/v/release/Badnite-Tech-Games/confcrow?label=s%C3%BCr%C3%BCm" alt=""></a> <a href="https://github.com/Badnite-Tech-Games/confcrow/releases"><img src="https://img.shields.io/github/downloads/Badnite-Tech-Games/confcrow/total?label=indirme" alt=""></a> <a href="LICENSE"><img src="https://img.shields.io/badge/lisans-MIT-blue" alt=""></a> <a href="https://github.com/Badnite-Tech-Games/confcrow/releases/latest"><img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-555" alt=""></a> <a href="https://dotnet.microsoft.com"><img src="https://img.shields.io/badge/.NET-11-512BD4" alt=""></a></p>
<p align="center">Ayar dosyanı bırak. Confcrow türünü anlar, yanlışı gösterir ve düzenler.<br>Ücretsiz ve açık kaynak, Windows ve Linux için, <a href="https://badnite.tech/software/tr/">badnite.tech</a>. Her şey bilgisayarında kalır.</p>
<p align="center"><a href="https://github.com/Badnite-Tech-Games/confcrow/releases/latest"><b>İndir</b></a> · <a href="https://badnite.tech/software/tr/#confcrow">Web sitesi</a> · <a href="README.md">English</a></p>

![Confcrow](docs/screenshots/tr/check.png)

## Özellikler

**Tanır**
- Türü dosya adından ve içeriğinden anlar; istersen değiştirirsin
- Dosya aç, sürükle bırak, metin yapıştır ya da klasörü tara

**Denetler**
- Hatalar sade dille, satır numarasıyla
- Riskli ayarlar, açık yazılmış parolalar ve özel anahtarlar
- netplan, Docker Compose, Kubernetes, nginx, Apache, sshd, systemd, fstab, hosts ve crontab kuralları

**Düzenler**
- YAML, JSON, TOML, XML, INI, .env, nginx, Apache, sshd, systemd, fstab, hosts, crontab, HTML, CSS, JavaScript, TypeScript, SQL ve Markdown
- Değiştirmeden önce yan yana önizleme
- Anlamı değiştirecek sonucu uygulamaz

**Güvenle kaydeder**
- Eski halin yedeği
- Satır sonu ve BOM korunur
- Başka yerde değişen dosyanın üstüne yazmaz

Türkçe ve İngilizce, açık ve koyu görünüm.

## Ekran görüntüleri
![](docs/screenshots/tr/start.png)

| Düzenleme | Açık görünüm |
|---|---|
| ![Önizleme](docs/screenshots/tr/tidy.png) | ![Açık](docs/screenshots/tr/light.png) |

## Kurulum
Paketi [Releases](https://github.com/Badnite-Tech-Games/confcrow/releases/latest) sayfasından indir.

- **Windows:** kurulumu çalıştır ya da portable sürümü aç. Dosyalar kod imzalı değil; Windows sorarsa *Ek bilgi*, sonra *Yine de çalıştır*.
- **Linux:** `sudo apt install ./confcrow_*_amd64.deb` ya da portable arşivi aç.

## Desteklenen dosyalar
| Dosya | Denetim | Düzenleme |
|---|---|---|
| YAML, netplan, Docker Compose, Kubernetes | ✓ | ✓ |
| JSON, TOML, XML, INI, .env | ✓ | ✓ |
| nginx, Apache, sshd_config, systemd | ✓ | ✓ |
| fstab, hosts, crontab | ✓ | ✓ |
| Dockerfile, shell, CSV, log | ✓ | – |
| HTML, CSS, JavaScript, TypeScript, SQL, Markdown | – | ✓ |
| Diğer her şey | – | – |

## Klavye
| Tuş | İşlem |
|---|---|
| Ctrl+O | Aç |
| Ctrl+N | Yapıştırmak için boş sayfa |
| Ctrl+Shift+F | Düzenle & hizala |
| Ctrl+S | Kaydet |
| Ctrl+F | Bul |

## Nasıl çalışır
```
Dosyanız  ──►  türünü anla  ──►  denetle  ──►  düzenle  ──►  anlamı karşılaştır  ──►  önizle  ──►  yedekle ve kaydet
```
Düzenlenen sonuç yeniden okunur ve aslıyla karşılaştırılır. Anlam farklıysa önerilmez.

## Otomatik güncelleme
Kurulu Windows sürümü açılışta son sürümü kontrol eder, kurulum dosyasını arka planda indirir, ECDSA P-256 imzasını doğrular ve uygulamayı kapattığınızda kurar. İmzasız ya da değiştirilmiş dosya asla çalıştırılmaz. Portable ve Linux paketleri elle güncellenir.

## Kullanılan diller ve araçlar
| Bölüm | Dil ve araç |
|---|---|
| Uygulama çekirdeği | C#, .NET 11, ASP.NET Core minimal API |
| Pencere | Photino.NET (Windows’ta WebView2, Linux’ta WebKitGTK) |
| Motor ve arayüz | JavaScript, HTML, CSS |
| Editör | CodeMirror 6 |
| Biçimleme ve okuma | Prettier, yaml, smol-toml, sql-formatter, fast-xml-parser |
| Paketleme | esbuild, NSIS, Bash, PowerShell |

## Klasör yapısı
| Klasör | İçerik |
|---|---|
| `web/engine/` | Tür tanıma, denetim kuralları, biçimleyiciler |
| `web/`, `ui/` | Arayüz |
| `src/` | Dosya açma ve kaydetme, güncelleyici, self-test |
| `tests/` | Motor testleri |
| `packaging/` | Kurulum, .deb, imzalama, üçüncü taraf lisansları |

## Derleme
.NET 11 SDK ve Node.js gerekir.
```bash
npm ci && npm run build     # arayüz
dotnet run                  # uygulamayı başlat
npm test                    # motor testleri
dotnet run -- --self-test   # dosya işlemleri testleri
bash packaging/build.sh     # tüm paketler
```

## Gizlilik
Confcrow sizinle ya da dosyalarınızla ilgili hiçbir veri göndermez. Kurulu Windows sürümü açılışta GitHub'a yeni sürüm olup olmadığını sorar; Ayarlar'dan kapatabilirsiniz.

## Kod imzalama politikası
Windows dosyaları henüz kod imzalı değil. Açık kaynak projelere ücretsiz imza veren SignPath Foundation programına başvurmayı planlıyoruz.
Kod yazan, inceleyen ve sürüm onaylayanlar: [Badnite-Tech-Games](https://github.com/Badnite-Tech-Games) kuruluşunun sahipleri.

## Lisans
[MIT](LICENSE). Bileşenler: [THIRD-PARTY.md](packaging/THIRD-PARTY.md).
