# Grafana AI Kota Monitörü

**SEN0415 Advanced Web Programming · Final projesi · Fall 2026 · İstanbul Kültür Üniversitesi**

**Grup:** Ahmet Deniz Sezgin, İrem Ayranpınar
**Repo:** https://github.com/Ahmetdoesreal/Grafana-AI-Overview

Claude, ChatGPT/Codex ve Google Antigravity hesaplarının **5 saatlik** ve **haftalık** kota kullanımını tek bir Grafana
panosunda gösteren iki Grafana eklentisi ve onları besleyen yerel bir servis. Panel, kotaların ne zaman biteceğini
tahmin eder. **Yorumla** butonu da kota durumunu bir yapay zekâ modeline (Codex ya da yerel bir Ollama modeli) yorumlatır.

Görseller örnek kota verileriyle alınmıştır. Tam çözünürlükte açmak için görsele tıklayın.

[![Claude, ChatGPT/Codex ve Antigravity kota kartları](teslim/ekran-goruntusu-kota-kartlari.png)](teslim/ekran-goruntusu-kota-kartlari.png?raw=true)

[![Kalan kota geçmişi ve sağlayıcı lejantı](teslim/ekran-goruntusu-kalan-kota.png)](teslim/ekran-goruntusu-kalan-kota.png?raw=true)

**İçindekiler:** [Özellikler](#özellikler) · [Mimari](#mimari) · [Gereksinimler](#gereksinimler) ·
[Kurulum](#kurulum-ve-çalıştırma) · [Ayarlar](#ayarlar) · [Testler](#testler) ·
[Bonus](#bonus-olarak-talep-ettiklerimiz) · [Sınırlamalar](#bilinen-sınırlamalar) · [Bakım notları](#bakım-notları) ·
[Teslim](#teslim-cats)

## Özellikler

- **Üç kart:** Claude, ChatGPT/Codex ve Antigravity, her biri kendi logosuyla. Her kota penceresi için kalan kota
  çubuğu, sıfırlanmaya kalan süre, tükenme tahmini ve son başarılı güncelleme saati gösterilir.
- **Durumlar:** Hesabın planında olmayan pencere **"Bu planda yok"**, okunamayan değer **"Veri alınamadı"** olarak
  görünür. Son okuması başarısız olan sağlayıcıda **"güncel değil (… önce)"** yazar ve son başarılı ölçüm ekranda kalır.
- **Antigravity grup seçici:** Gemini ve Claude/GPT gibi model grupları birlikte seçilebilir. Her grup kendi 5 saatlik
  ve haftalık kotasını gösterir. Gruplar doğrudan `agy usage` çıktısından gelir.
- **Abonelik ve CLI sürümü:** Claude ve Codex kartlarında CLI'ın bildirdiği abonelik düzeyi görünür. Antigravity bu
  bilgiyi vermediği için kartında "Abonelik bilgisi bildirilmedi" yazar. Servis her okumadan önce CLI'ı ve sürümünü
  kontrol eder. Eksik ya da eski bir CLI kartta açıklanır, başarılı kartta kullanılan sürüm görünür.
- **Tükenme tahmini:** Tek ölçümden bile hesaplanır. Pencerenin uzunluğu ve sıfırlanmaya kalan süre bilindiği için
  pencerenin ne kadar süredir açık olduğu bulunur. *Kullanılan % / geçen saat* ortalama hızı verir.
  Örnek: 5 saatlik pencerede %66 kullanılmış ve sıfırlanmaya 1 saat var. Pencere 4 saattir açık, hız saatte %16,5.
  Kalan %34 yaklaşık 2 saat yeter, yani kota bitmeden sıfırlanır. Kayıtlı eski ölçümler varsa son dönemin hızı kullanılır.
- **Yorumla (yapay zekâ):** Panel, Grafana'dan gelen veriden soruyu kendi kodunda hazırlar ve kota servisine gönderir.
  Varsayılan model **Codex**'tir: kota monitörü, tavsiyeyi izlediği kotalardan birine sorar ve bunu yaparken o kotadan
  biraz harcar. Panel ayarından kota harcamayan yerel bir **Ollama** modeline geçilebilir.
- **Geçmiş:** Her ölçüm SQLite'a kaydedilir. İkinci panel kalan kotayı zaman içinde çizer: %100 kotanın tamamen boş
  olduğu anlamına gelir, kullanım arttıkça çizgi aşağı iner. Lejantta sağlayıcı, model grubu ve pencere süresi yazar.
  Kesikli çizgiler 5 saatlik, düz çizgiler haftalık kotalardır.

## Mimari

```mermaid
flowchart LR
    subgraph grafana["Grafana (Docker, :3000)"]
        datasource["sen0415-quota-datasource"]
        panel["sen0415-quota-panel<br/>(kartlar)"]
    end

    subgraph host["Bilgisayar (127.0.0.1)"]
        service["quota-service<br/>(:8787, Node)"]
        claude["claude<br/>Claude Code /usage (PTY)"]
        codex["codex<br/>codex app-server rateLimits"]
        agy["antigravity<br/>agy usage --json"]
        db[("SQLite<br/>ölçüm geçmişi + tahmin")]
        ai["AI<br/>codex exec / Ollama"]
    end

    datasource -- "REST / CORS" --> service
    datasource -- "DataFrame" --> panel
    panel -- "Yorumla (fetch)" --> service
    service --> claude
    service --> codex
    service --> agy
    service --> db
    service --> ai
```

| Klasör | İçerik |
|---|---|
| [`sen0415-quota-panel/`](sen0415-quota-panel/) | Panel eklentisi: kartlar, panel seçenekleri, Yorumla kutusu, hazır pano (`provisioning/`) |
| [`sen0415-quota-datasource/`](sen0415-quota-datasource/) | Data source eklentisi: servisi okur, sonucu tabloya ya da zaman serisine çevirir |
| [`quota-service/`](quota-service/) | CLI'ları çalıştıran yerel servis ([ayrıntılı README](quota-service/README.md)) |
| [`teslim/`](teslim/) | Ekran görüntüleri, demo videosu ve senaryosu |
| [`start.sh`](start.sh) | Eklentileri derleyip Grafana'yı ve servisi tek komutla başlatır (Linux, macOS) |
| [`docker-compose.yml`](docker-compose.yml) | Her şeyi Docker'da çalıştırır (Windows dahil); bkz. [Docker ile çalıştırma](#docker-ile-çalıştırma-windows-macos-linux) |

**Neden tarayıcıdan doğrudan erişim?** Grafana Docker içinde çalışır. Servis ise kullanıcının hesaplarıyla CLI
çalıştırdığı için yalnızca bilgisayarın `127.0.0.1` adresini dinler. Grafana'nın veri proxy'si container içinden bu
adrese ulaşamaz. Bu yüzden data source servisi tarayıcıdan çağırır, servis de CORS ile yalnızca Grafana adresine izin verir.

**Yenileme nasıl çalışıyor?** Pano her sağlayıcıyı ayrı sorgular. Servis, yenileme aralığı dolmuş sağlayıcının CLI'ını
ayrı bir Node.js worker thread'inde çalıştırır (varsayılan aralıklar: Claude 15 dk, Codex 5 dk, Antigravity 10 dk).
Bir kartın sonucu hazır olunca Grafana onu beklemeden gösterir. Aynı sağlayıcıya aynı anda gelen istekler tek okumayı
paylaşır. Zamanlayıcı yoktur: pano kapanınca yeni okuma başlamaz.

## Gereksinimler

- Linux (Ubuntu 22.04'te denendi), Docker ve Docker Compose
- Node.js 24 LTS. Sürümü proje için seçmek için [nvm](https://github.com/nvm-sh/nvm#installing-and-updating) önerilir.
- Python 3 (Claude'un `/usage` ekranını sanal terminalde okumak için)
- Giriş yapılmış CLI'lar:
  - **Claude Code** (`claude auth login`, abonelik hesabıyla)
  - **Codex CLI** (`codex login`, ChatGPT hesabıyla)
  - **Antigravity CLI** `agy` **≥ 1.5.22** (`agy usage` bu sürümle geldi)
- İsteğe bağlı: [Ollama](https://ollama.com) ve bir model (varsayılan `qwen2.5:3b`)

Kota okumak model kotası harcamaz: `/usage`, `rateLimits/read` ve `agy usage` sıfır token kullanır. Kota harcayan tek
işlem, Codex seçiliyken **Yorumla** butonudur.

## Kurulum ve çalıştırma

```bash
git clone https://github.com/Ahmetdoesreal/Grafana-AI-Overview.git
cd Grafana-AI-Overview
./start.sh
```

`start.sh` Node 24'ü seçer, iki eklentiyi derler, Grafana'yı başlatır ve kota servisini çalıştırır. Pano
[localhost:3000/d/ai-kota-monitoru](http://localhost:3000/d/ai-kota-monitoru) adresinde açılır. Data source ve pano
otomatik kurulur (provisioning).

- Kota servisini durdurmak: `Ctrl+C`
- Grafana'yı durdurmak: `docker compose -f sen0415-quota-panel/docker-compose.yaml stop`

### Docker ile çalıştırma (Windows, macOS, Linux)

Bilgisayarda yalnızca Docker gerekir. Windows'ta WSL 2 altyapılı [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/)
kullanın. Node.js, Python ve üç CLI imajın içinde gelir. CLI girişleri container'da yapılır ve bilgisayardaki
girişlerinizden ayrı tutulur.

**1. Başlatın.** İlk derleme birkaç dakika sürer:

```bash
git clone https://github.com/Ahmetdoesreal/Grafana-AI-Overview.git
cd Grafana-AI-Overview
docker compose up -d --build
```

**2. CLI'lara bir kez giriş yapın.** Her komut bir bağlantı verir; bağlantıyı tarayıcıda açıp hesabınızla giriş yapın.

```bash
docker compose exec quota-service claude auth login
```

```bash
docker compose exec quota-service codex login --device-auth
```

```bash
docker compose exec quota-service agy login --no-browser
```

Claude ve Antigravity, tarayıcıda gösterilen kodu terminale yapıştırmanızı ister. Codex ise terminalde bir kod
gösterir; o kodu tarayıcıdaki sayfaya girersiniz. Girişler `cli-logins` volume'unda saklanır, container yeniden
başlasa da kalır.

**3. Panoyu açın:** [localhost:3000/d/ai-kota-monitoru](http://localhost:3000/d/ai-kota-monitoru). Kartlar bir
sonraki yenilemede dolar.

- Durdurmak: `docker compose down`. Girişler ve ölçüm geçmişi volume'larda kalır.
- Girişler ve geçmiş dahil her şeyi silmek: `docker compose down -v`
- Servis kayıtları: `docker compose logs -f quota-service`
- Ollama varsayılan olarak bilgisayardaki `http://host.docker.internal:11434` adresinden okunur. Başka bir model için
  `OLLAMA_MODEL=qwen2.5:7b docker compose up -d` gibi başlatın. Linux'ta Ollama yalnızca `127.0.0.1`'i dinliyorsa
  container ona ulaşamaz; Ollama'yı `OLLAMA_HOST=0.0.0.0` ile başlatın.
- Bu kurulum ile `start.sh` ya da `sen0415-quota-panel/docker-compose.yaml` aynı anda çalışmaz; hepsi 3000 ve 8787
  portlarını kullanır.
- Grafana girişsiz açılır ve herkese yönetici yetkisi verir. Bu yüzden iki port da yalnızca bilgisayarın kendisinden
  (`127.0.0.1`) erişilebilir.

### Elle kurulum

Önce Node 24'ü seçin (`.nvmrc` dosyasındaki sürüm):

```bash
nvm install
nvm use
```

**1. Kota servisini başlatın.** Bağımlılığı yoktur, `npm install` gerekmez:

```bash
cd quota-service
npm start            # http://127.0.0.1:8787
```

Kontrol için `curl http://127.0.0.1:8787/api/usage` üç sağlayıcının verisini döndürmelidir. İlk istek yaklaşık 6 sn sürer.

**2. İki eklentiyi derleyin.** Yeni bir terminalde, repo kökünden:

```bash
cd sen0415-quota-datasource && npm install && npm run build && cd ..
cd sen0415-quota-panel && npm install && npm run build
```

**3. Grafana'yı başlatın.** `sen0415-quota-panel` klasöründe çalıştırın, iki eklentiyi birden yükler:

```bash
docker compose up -d --build
```

**4. Panoyu açın:** http://localhost:3000/d/ai-kota-monitoru. Data source ayarlarındaki **Save & test** butonu
servisin çalıştığını doğrular.

Geliştirme sırasında `npm run dev` kodu izleyip yeniden derler. `plugin.json` değişirse Grafana'yı
`docker compose restart` ile yeniden başlatın.

## Ayarlar

| Nerede | Ayar |
|---|---|
| Panel seçenekleri | Kullanılan / kalan gösterimi, uyarı ve kritik eşikleri, tükenme tahmini, varsayılan Antigravity grubu, Yorumla kutusu, AI motoru (Codex / Ollama) |
| Data source sorgusu | Veri türü (güncel kota tablosu / geçmiş zaman serisi), sağlayıcı, grup (`$degisken` alabilir), geçmişte kullanılan ya da kalan kota, sağlayıcı başına yenileme aralığı |
| Data source değişken sorgusu | `providers`, `groups(antigravity)` |
| Data source ayarları | Servis adresi, Ollama API adresi ve modeli |
| Servis ortam değişkenleri | Port, yenileme aralıkları, `AI_BACKEND`, `OLLAMA_URL`, `OLLAMA_MODEL` ([liste](quota-service/README.md#configuration-environment-variables)) |

**Yenileme aralığı:** **AI kota durumu → Edit → Queries → Güncel kota** altında ilgili sağlayıcının kaydırıcısını
**1–60 dakika** arasında ayarlayın. Pano kaydedilince seçim de saklanır. Servis, süre dolduktan sonra gelen ilk pano
sorgusunda CLI'ı çalıştırır.

**Ollama:** **Connections → Data sources → AI Kota Servisi → Ollama bağlantı ayarları** bölümüne API adresini ve modelin
tam etiketini (ör. `qwen3.5:9b-mtp-nvfp4`) yazın. **Ollama bağlantısını test et** düğmesi, modeli yüklemeden sunucudaki
model listesini kontrol eder. Test başarılıysa **Save & test** ile kaydedin ve panelde **AI motoru → Ollama (yerel)**
seçin. Alanlar boş bırakılırsa servisin `OLLAMA_URL` ve `OLLAMA_MODEL` ayarları kullanılır.

Güvenlik için bu ekrandan yalnızca yerel ağ adresleri (`localhost`, `127.x`, `10.x`, `172.16–31.x`, `192.168.x`)
girilebilir. Ollama başka bir makinedeyse (örneğin kota servisi bir sanal makinede, Ollama ana bilgisayarda çalışıyorsa)
o makinenin yerel ağ adresini yazın. Ana makine adı ya da yerel ağ dışındaki bir adres için servisi `OLLAMA_URL` ile başlatın.

## Testler

```bash
cd quota-service && npm test                    # 33 test: CLI kontrolü, ayrıştırıcılar, tahmin, önbellek, HTTP, AI
cd sen0415-quota-panel && npm run test:ci       # 14 test: veri modeli, AI sorusu
cd sen0415-quota-datasource && npm run test:ci  # 8 test: DataFrame dönüşümleri, bağımsız yenileme
```

Ayrıştırıcı testleri, gerçek CLI çıktılarından alınmış örneklerle çalışır (`quota-service/test/fixtures/`). İki
eklentide de `npm run typecheck` ve `npm run lint` temiz geçer. Playwright e2e testleri (`tests/`) yazıldı ama
çalıştırılmadı; Chromium ve çalışan bir servis gerektirir: `npx playwright install chromium && npm run e2e`.

## Bonus olarak talep ettiklerimiz

Ödevdeki "Bonus Point Guide" tablosuna göre:

| Kategori | Ne yaptık |
|---|---|
| **Datasource add (5)** | Sıfırdan yazılmış `sen0415-quota-datasource` eklentisi |
| **Datasource ops** | REST API'den okuma; sorgu editöründe veri türü, sağlayıcı, grup, grafik değeri ve sağlayıcı başına yenileme aralığı; tablo ve zaman serisine dönüştürme; erişilemeyen servis için anlaşılır hata ve Save & test sağlık kontrolü; dashboard değişkeni sorguları |
| **Datasource usage (1)** | Panel, Grafana sorgusundan gelen gerçek veriyi çiziyor |
| **Panel ops** | 7 panel seçeneği; etkileşim (grup seçici, hız bilgisi veren ipucu, Yorumla butonu); duyarlı ızgara düzeni; canlı geri sayım; durum ayrımları |
| **Additional panel (1)** | Aynı data source ile çizilen kalan kota geçmişi paneli |
| **AI** | Panel JS kodunda Grafana verisinden soru hazırlanıyor, model tavsiye veriyor. Codex kendi kotasını harcayarak kotaları yorumluyor. Tahmin açıklanabilir bir formülle hesaplanıyor, model yalnızca yorumluyor. Ollama ile yerel model seçeneği var. |
| **GitHub (1)** | https://github.com/Ahmetdoesreal/Grafana-AI-Overview |
| **Documentation (1)** | Bu README ve [servis README'si](quota-service/README.md) |
| **Test (1)** | 55 birim testi (servis, panel, data source) |
| **Good code** | Bağımlılıksız servis; ayrıştırma, tahmin ve dönüşümler test edilebilir saf fonksiyonlar; [bakım notları](#bakım-notları) |

Talep etmediklerimiz: WebSocket (5), Superset (5). YouTube (1): demo videosu yüklenirse bağlantısı buraya eklenecek.

## Bilinen sınırlamalar

- **Claude okuması ekran metnine dayanıyor.** Claude Code'un `/usage` için etkileşimsiz bir komutu yok. Servis onu
  sanal terminalde açıp ekranı ayrıştırıyor. Claude Code arayüzü değişirse bu okuma bozulabilir; o durumda yalnızca
  Claude kartı "Veri alınamadı" gösterir.
- **Antigravity grupları hesaba bağlı.** Seçici, `agy usage` hangi grupları döndürürse onları listeler.
- **Eklentiler imzasız.** `docker-compose.yaml`, iki eklentiyi `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS` ile yükler.
- **Küçük yerel model zayıf.** `qwen2.5:3b` ile denemede yanıt 41 sn sürdü ve tarihleri yanlış yazdı. Codex aynı soruya
  yaklaşık 5 sn'de doğru yanıt verdi.
- **Geçmiş seyrek.** Ölçümler yalnızca pano açıkken alınır.
- **Windows'ta yalnızca Docker ile.** Claude okuyucusu Python'un Unix'e özgü `pty` modülünü kullandığı için kota
  servisi Windows'ta doğrudan çalışmaz; `start.sh` de bir Bash betiğidir. Windows'ta
  [Docker ile çalıştırma](#docker-ile-çalıştırma-windows-macos-linux) yolunu kullanın. Servis imajı yaklaşık 2 GB'tır.
- **Geçmiş sorgusunda grup filtresi kimlikle çalışır.** Kayıtlarda yalnızca grup kimliği tutulduğu için geçmiş
  sorgusunda `gemini-models` çalışır, `Gemini Models` çalışmaz. Güncel kota sorgusunda ikisi de çalışır.

## Bakım notları

Kodu yeni devralan biri için en kolay gözden kaçacak noktalar.

### Data source ile panel arasındaki tablo sözleşmesi

Data source, **Güncel kota** sorgusunu her kota penceresi için bir satır olan tek bir tabloya çevirir
([`transform.ts`](sen0415-quota-datasource/src/transform.ts) → `snapshotsToFrame`). Panel bu sütunları **adıyla** okur
([`model.ts`](sen0415-quota-panel/src/model.ts) → `framesToProviders`). Bir sütunun adı değişirse derleyici hata vermez,
panel o değeri boş gösterir. Bu yüzden sütunlar iki tarafta birlikte değiştirilmelidir:

| Sütun | Tür | Anlamı |
|---|---|---|
| `provider` | metin | `claude`, `codex`, `antigravity` (panel bu sütunu görmezse tabloyu yok sayar) |
| `availability` | metin | `ok`, `not_in_plan`, `unknown` (panel tabloyu bu sütundan tanır) |
| `status`, `error`, `plan`, `cliVersion` | metin | Sağlayıcının durumu, son hata, abonelik ve CLI sürümü |
| `lastSuccessAt` | zaman | Son başarılı okuma |
| `refreshIntervalSeconds` | sayı | O sağlayıcı için geçerli yenileme aralığı |
| `groupId`, `group`, `groupDescription` | metin | Model grubu (Antigravity'de birden çok, diğerlerinde tek) |
| `window`, `label` | metin | Pencere kimliği (`5h`, `weekly`, `weekly:<model>`) ve CLI'daki etiketi |
| `usedPercent` | sayı | Kullanılan yüzde |
| `resetsAt` | zaman | Pencerenin sıfırlanacağı an |
| `averageRatePerHour`, `recentRatePerHour`, `forecastBasis` | sayı / metin | Tahminde kullanılan hızlar ve hangisinin seçildiği |
| `exhaustsAt`, `willExhaustBeforeReset` | zaman / mantıksal | Tükenme tahmini |

Grubu olmayan (henüz okunamamış ya da hata veren) bir sağlayıcı yalnızca `provider`, durum sütunları ve
`availability: unknown` içeren tek bir satırla gelir. Böylece panel hata mesajını yine gösterebilir.

### Birden çok yerde tutulan değerler

İki eklenti ayrı derlendiği için bazı sabitler kopyalanmıştır. Birini değiştirirken diğerlerini de değiştirin. Her
kopyanın yanında diğerinin yerini söyleyen bir yorum vardır.

| Değer | Yerler |
|---|---|
| Sağlayıcı listesi, sırası ve başlıkları | `sen0415-quota-datasource/src/types.ts`, `sen0415-quota-panel/src/model.ts` |
| Pencere başlıkları (`5 saatlik`, `Haftalık`) | datasource `transform.ts`, panel `model.ts` |
| Servis adresi `http://127.0.0.1:8787` | datasource `types.ts`, panel `QuotaPanel.tsx`, `provisioning/datasources/datasources.yml` |
| Varsayılan yenileme aralıkları (15 / 5 / 10 dk) | `quota-service/src/server.js`, datasource `QueryEditor.tsx`, README'ler |
| Geliştirici adları | iki eklentideki `constants.ts` |

### Yeni bir sağlayıcı eklemek

1. `quota-service/src/providers/<ad>.js`: CLI'ı çalıştıran `read<Ad>()` ve çıktıyı `{ plan, groups[] }` biçimine
   çeviren saf bir `parse…()` fonksiyonu. Gerçek bir CLI çıktısını `test/fixtures/` altına koyup ayrıştırıcıyı test edin.
2. `quota-service/src/provider-worker.js`: `readers` tablosuna komut adı, gerekiyorsa en düşük sürüm (`minimum`) ve
   ek komutlar (`requires`).
3. `quota-service/src/server.js`: `ProviderCache` içindeki `providers` listesine, kendi `*_REFRESH_MIN` değişkeniyle.
4. Data source: `types.ts` içindeki `ProviderName`, `PROVIDERS`, `PROVIDER_LABELS` ve `QueryEditor.tsx` içindeki
   `defaultMinutes`.
5. Panel: `model.ts` içindeki `ProviderName`, `PROVIDER_ORDER`, `PROVIDER_TITLES`; `ProviderCard.tsx` içindeki
   `providerVisuals` (logo ve renk) ve `src/img/` altına logo.
6. Birden çok model grubu seçilebilecekse Antigravity'ye özel kontrolleri genişletin: `model.ts` → `visibleGroups`,
   `ProviderCard.tsx` → `multiple`, `ai.ts` → `showGroup`.

## Teslim (CATS)

- [x] Eklenti klasörleri (kaynak kod, `plugin.json`, build script'leri): `sen0415-quota-panel/`, `sen0415-quota-datasource/`
- [x] Kota servisi ve başlatma betiği: `quota-service/`, `start.sh`
- [x] Adlarımızın göründüğü ekran görüntüsü: `teslim/`
- [x] GitHub bağlantısı
- [x] 1–2 dakikalık demo videosu: [teslim/demo-video.mp4](teslim/demo-video.mp4) (altyazılı, sessiz; anlatım metni
  [teslim/demo-senaryosu.md](teslim/demo-senaryosu.md))
- [ ] **İki grup üyesi de** aynı dosyaları ayrı ayrı yükleyecek ve grup üyelerini belirtecek.
