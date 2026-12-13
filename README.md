# Grafana AI Kota Monitörü

**SEN0415 Advanced Web Programming · Final projesi · Fall 2026 · İstanbul Kültür Üniversitesi**

**Grup:** Ahmet Deniz Sezgin, İrem Ayranpınar
**Repo:** https://github.com/Ahmetdoesreal/Grafana-AI-Overview

Claude, ChatGPT/Codex ve Google Antigravity hesaplarının **5 saatlik** ve **haftalık** kota kullanımını tek bir
Grafana panosunda gösteren iki Grafana eklentisi ve bunları besleyen yerel bir servis. Panel, kotaların ne zaman
biteceğini tahmin ediyor ve "Yorumla" butonuyla bir yapay zekâ modelinden (şimdilik Codex'in kendisinden) tavsiye alıyor.

Görseller örnek kota verileriyle alınmıştır. Tam çözünürlükte açmak için görsele tıklayın.

[![Claude, ChatGPT/Codex ve Antigravity kota kartları](teslim/ekran-goruntusu-kota-kartlari.png)](teslim/ekran-goruntusu-kota-kartlari.png?raw=true)

[![Kalan kota geçmişi ve sağlayıcı lejantı](teslim/ekran-goruntusu-kalan-kota.png)](teslim/ekran-goruntusu-kalan-kota.png?raw=true)

## Ne yapıyor?

- **Üç kart:** Claude, ChatGPT/Codex ve Antigravity logolarıyla gösterilir. Her pencere için kalan kota çubuğu, sıfırlanmaya kalan süre,
  tükenme tahmini ve son başarılı güncelleme saati.
- **Durumlar:** Hesap planında olmayan pencere **"Bu planda yok"**, okunamayan değer **"Veri alınamadı"**, son sorgusu
  başarısız olan sağlayıcı **"güncel değil (… önce)"** olarak görünür; son başarılı ölçüm ekranda kalır.
- **Antigravity grup seçici:** Kartta Gemini ve Claude/GPT gibi birden fazla model grubu aynı anda seçilebilir.
  Her grup, modelleriyle birlikte 5 saatlik ve haftalık kotalarını ayrı gösterir. Seçenekler `agy usage` çıktısından gelir.
- **Abonelik:** Claude ve Codex kartlarında CLI'ın bildirdiği abonelik düzeyi görünür. Antigravity'nin kota çıktısı
  abonelik düzeyini içermediğinde kartta “Abonelik bilgisi bildirilmedi” yazar.
- **CLI uyumluluğu:** Servis kota okumasından önce komutları ve sürümlerini kontrol eder. Eksik veya uyumsuz
  bir komut ilgili kartta açıklanır. Başarılı kartta kullanılan CLI sürümü görünür.
- **Tükenme tahmini:** Tek ölçümden bile hesaplanır. Pencerenin uzunluğu ve sıfırlanmaya kalan süre bilindiği için
  pencerenin ne zamandır açık olduğu bulunur; *kullanılan % / geçen saat* ortalama hızı verir. Örnek: 5 saatlik pencerede
  %66 kullanıldı, sıfırlanmaya 1 saat var → 4 saattir açık → saatte %16,5 → kalan %34 yaklaşık 2 saat yeter, kota bitmeden
  sıfırlanır. Kaydedilen eski ölçümler varsa son dönem hızı da kullanılır.
- **Yorumla (AI):** Panel, Grafana'dan aldığı veriden soruyu kendi kodunda hazırlar ve modele sorar. Varsayılan model
  **Codex**: kota monitörü, tavsiyeyi izlediği kotalardan birine sorar ve bunu yaparken o kotadan biraz harcar.
  Panel ayarından yerel bir **Ollama** modeline geçilebilir.
- **Geçmiş:** Her ölçüm SQLite'a kaydedilir. İkinci panel kalan kotayı çizer. %100 tam kotadır ve kullanım arttıkça
  çizgi aşağı iner. Lejant, sağlayıcı ve model grubunu pencere süresiyle birlikte gösterir. Kesikli çizgiler
  5 saatlik, düz çizgiler haftalık kotaları temsil eder.

## Mimari

```
 Grafana (Docker, :3000)                          Bilgisayar (127.0.0.1)
┌───────────────────────────────┐   fetch     ┌──────────────────────────────────────────┐
│ sen0415-quota-panel (kartlar) │──(Yorumla)─▶│ quota-service (:8787, Node)               │
│            ▲                  │             │  ├─ claude: Claude Code /usage (PTY)       │
│            │ DataFrame        │             │  ├─ codex: codex app-server rateLimits     │
│ sen0415-quota-datasource      │──REST/CORS─▶│  ├─ antigravity: agy usage --json          │
└───────────────────────────────┘             │  ├─ SQLite (ölçüm geçmişi) + tahmin        │
                                              │  └─ AI: codex exec / Ollama                │
                                              └──────────────────────────────────────────┘
```

| Klasör | İçerik |
|---|---|
| [`sen0415-quota-panel/`](sen0415-quota-panel/) | Panel eklentisi: kartlar, seçenekler, AI yorum kutusu, hazır pano (`provisioning/`) |
| [`sen0415-quota-datasource/`](sen0415-quota-datasource/) | Data source eklentisi: servisi okuyup tablo / zaman serisine çevirir |
| [`quota-service/`](quota-service/) | CLI'ları çalıştıran yerel servis ([ayrıntılı README](quota-service/README.md)) |
| [`teslim/`](teslim/) | Ekran görüntüleri |

**Neden tarayıcıdan doğrudan erişim?** Grafana Docker içinde çalışıyor; servis ise kullanıcının hesaplarıyla CLI
çalıştırdığı için yalnızca bilgisayarın `127.0.0.1` adresini dinliyor. Grafana'nın veri proxy'si container içinden bu
adrese ulaşamaz. Bu yüzden data source servisi tarayıcıdan çağırır, servis de CORS ile yalnızca Grafana adresine izin verir.

**Yenileme nasıl çalışıyor?** Pano her sağlayıcıyı ayrı ayrı sorgular. Servis, aralığı dolan sağlayıcının CLI'ını ayrı
bir Node.js worker thread'inde çalıştırır (Claude 15 dk, Codex 5 dk, Antigravity 10 dk). Bir kartın sonucu hazır olduğunda
Grafana onu hemen gösterir. Aynı sağlayıcıya eş zamanlı gelen istekler tek çalıştırmayı paylaşır. Pano kapanınca yeni sorgu başlamaz.

## Gereksinimler

- Linux (Ubuntu 22.04'te denendi), Docker, Node.js 24 LTS, Python 3
- Node.js sürümünü proje için seçmek için [nvm](https://github.com/nvm-sh/nvm#installing-and-updating)
- Giriş yapılmış CLI'lar:
  - **Claude Code** (`claude auth login`, abonelik hesabı ile)
  - **Codex CLI** (`codex login`, ChatGPT hesabı ile)
  - **Antigravity CLI** `agy` **≥ 1.5.22** (`agy usage` bu sürümle geldi)
- İsteğe bağlı: [Ollama](https://ollama.com) ve bir model (varsayılan `qwen2.5:3b`)

Kota okumak model kotası harcamaz (`/usage`, `rateLimits/read` ve `agy usage` sıfır token kullanır). Yalnızca "Yorumla"
butonu, Codex seçiliyse Codex kotasından harcar.

## Kurulum ve çalıştırma

```bash
git clone https://github.com/Ahmetdoesreal/Grafana-AI-Overview.git
cd Grafana-AI-Overview
./start.sh
```

`start.sh` Node 24'ü seçer, eklentileri derler ve Grafana ile kota servisini başlatır. Pano
[localhost:3000/d/ai-kota-monitoru](http://localhost:3000/d/ai-kota-monitoru) adresinde açılır.
`Ctrl+C` kota servisini durdurur. Grafana'yı durdurmak için
`docker compose -f sen0415-quota-panel/docker-compose.yaml stop` komutunu kullanın.

### Elle kurulum

```bash
nvm install          # .nvmrc dosyasındaki Node 24'ü kurar
nvm use              # yeni terminallerde proje klasöründen çalıştır
```

**1. Yerel servisi başlat** (bağımlılığı yok, `npm install` gerekmez):

```bash
cd quota-service
npm start            # http://127.0.0.1:8787
```

Kontrol: `curl http://127.0.0.1:8787/api/usage` üç sağlayıcının verisini döndürmeli (ilk istek ~6 sn sürer).

**2. İki eklentiyi derle** (yeni bir terminalde, repo kökünden):

```bash
cd sen0415-quota-datasource && npm install && npm run build && cd ..
cd sen0415-quota-panel && npm install && npm run build
```

**3. Grafana'yı başlat** (`sen0415-quota-panel` klasöründe; iki eklentiyi de yükler):

```bash
docker compose up -d --build
```

**4. Panoyu aç:** http://localhost:3000/d/ai-kota-monitoru

Data source ve pano otomatik olarak kurulur (provisioning). Data source ayarlarındaki **Save & test** butonu servisin
çalıştığını doğrular.

Geliştirme sırasında `npm run dev` kodu izleyip yeniden derler. `plugin.json` değişirse Grafana'yı
`docker compose restart` ile yeniden başlatmak gerekir.

### Ayarlar

| Nerede | Ayar |
|---|---|
| Panel seçenekleri | Kullanılan / kalan gösterimi, uyarı ve kritik eşikleri, tahmini göster, varsayılan Antigravity grubu, AI yorumunu göster, AI motoru (Codex / Ollama) |
| Data source sorgusu | Veri türü (güncel kota tablosu / geçmiş zaman serisi), sağlayıcı, grup (`$degisken` alabilir) ve sağlayıcı başına yenileme aralığı |
| Data source değişken sorgusu | `providers`, `groups(antigravity)` |
| Servis ortam değişkenleri | Port, yenileme aralıkları, `AI_BACKEND`, `OLLAMA_URL`, `OLLAMA_MODEL` ([liste](quota-service/README.md#configuration-environment-variables)) |

Ollama için **Connections → Data sources → AI Kota Servisi → Ollama bağlantı ayarları** bölümünde API adresini ve model
etiketini (ör. `qwen3.5:9b-mtp-nvfp4`) yazın. **Ollama bağlantısını test et** düğmesi modeli yüklemeden sunucudaki model
listesini kontrol eder. Başarılıysa **Save & test** ile ayarları kaydedin ve panelde **AI motoru → Ollama (yerel)** seçin.
Kota servisi VMware'de çalışıyorsa adres olarak VM'den erişilebilen Mac IP'sini kullanın. Alanlar boşsa servisin
`OLLAMA_URL` ve `OLLAMA_MODEL` ayarları kullanılır. Özel ana makine adları için `OLLAMA_URL` kullanın.

Yenileme aralığını değiştirmek için **AI kota durumu → Edit → Queries → Güncel kota** altında ilgili sağlayıcının
kaydırıcısını **1–60 dakika** arasında ayarlayın. Pano kaydedilince seçim de saklanır. Servis, süre dolduktan sonra
gelen ilk pano sorgusunda CLI'ı çalıştırır.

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

İki eklenti ayrı derlendiği için bazı sabitler kopyalanmıştır. Birini değiştirirken diğerlerini de değiştirin
(her kopyanın yanında diğerinin yerini söyleyen bir yorum vardır):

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

## Testler

```bash
cd quota-service && npm test                 # 33 test: CLI kontrolü, ayrıştırıcılar, tahmin, önbellek, HTTP, AI ucu
cd sen0415-quota-panel && npm run test:ci    # 14 test: veri modeli, AI sorusu
cd sen0415-quota-datasource && npm run test:ci  # 8 test: DataFrame dönüşümleri ve bağımsız yenileme
```

Ayrıştırıcı testleri, gerçek CLI çıktılarından alınmış örneklerle çalışır (`quota-service/test/fixtures/`).
Her iki eklentide `npm run typecheck` ve `npm run lint` temiz geçer. Playwright e2e testleri (`tests/`) yazıldı ancak
çalıştırılmadı (Chromium ve çalışan servis gerektirir: `npx playwright install chromium && npm run e2e`).

## Bonus olarak talep ettiklerimiz

Ödevdeki "Bonus Point Guide" tablosuna göre:

| Kategori | Ne yaptık |
|---|---|
| **Datasource add (5)** | Sıfırdan yazılmış `sen0415-quota-datasource` eklentisi |
| **Datasource ops** | REST API'den okuma; sorgu editöründe 3 parametre (veri türü, sağlayıcı, grup); tablo ve zaman serisine dönüştürme; erişilemeyen servis için anlaşılır hata ve Save & test sağlık kontrolü; dashboard değişkeni sorguları |
| **Datasource usage (1)** | Panel, Grafana sorgusundan gelen gerçek veriyi çiziyor |
| **Panel ops** | 7 panel seçeneği; etkileşim (grup seçici, hız bilgisi veren ipucu, Yorumla butonu); duyarlı ızgara düzeni; canlı geri sayım; durum ayrımları |
| **Additional panel (1)** | Aynı data source ile çizilen kalan kota geçmişi paneli |
| **AI** | Panel JS kodunda Grafana verisinden soru hazırlanıyor, model tavsiye veriyor. Codex kendi kotasını harcayarak kotaları yorumluyor; tahmin ise açıklanabilir bir formülle hesaplanıyor, model yalnızca yorumluyor. Ollama ile yerel model seçeneği var. |
| **GitHub (1)** | https://github.com/Ahmetdoesreal/Grafana-AI-Overview |
| **Documentation (1)** | Bu README ve [servis README'si](quota-service/README.md) |
| **Test (1)** | 55 birim testi (servis, panel, data source) |
| **Good code** | Bağımlılıksız servis; ayrıştırma, tahmin ve dönüşümler test edilebilir saf fonksiyonlar |

Talep etmediklerimiz: WebSocket (5), Superset (5). YouTube (1): demo videosu yüklenirse bağlantısı buraya eklenecek.

## Bilinen sınırlamalar

- **Claude okuması ekran metnine dayanıyor.** Claude Code'un `/usage` için etkileşimsiz bir komutu yok; servis onu sanal
  terminalde açıp ekranı ayrıştırıyor. Claude Code arayüzü değişirse bozulabilir; o durumda yalnızca Claude kartı
  "Veri alınamadı" gösterir.
- **Antigravity grup seçenekleri hesaba bağlı.** Seçici, `agy usage` hangi grupları döndürürse onları listeler.
- **Eklentiler imzasız.** `docker-compose.yaml` iki eklentiye `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS` ile izin veriyor.
- **Küçük yerel model zayıf.** `qwen2.5:3b` ile denemede yanıt 41 sn sürdü ve tarihleri yanlış yazdı; Codex aynı soruya
  ~5 sn'de doğru yanıt verdi.
- **Geçmiş seyrek.** Ölçümler yalnızca pano açıkken alınır.

## Teslim (CATS)

- [x] Eklenti klasörleri (kaynak kod, `plugin.json`, build script'leri): `sen0415-quota-panel/`, `sen0415-quota-datasource/`
- [x] Adlarımızın göründüğü ekran görüntüsü: `teslim/`
- [x] GitHub bağlantısı
- [x] 1–2 dakikalık demo videosu: [teslim/demo-video.mp4](teslim/demo-video.mp4) (altyazılı, sessiz; anlatım metni [teslim/demo-senaryosu.md](teslim/demo-senaryosu.md))
- [ ] **İki grup üyesi de** aynı dosyaları ayrı ayrı yükleyecek ve grup üyelerini belirtecek.
