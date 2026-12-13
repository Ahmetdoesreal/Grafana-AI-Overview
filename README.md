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
- **Prompt yaz:** Panodan Codex, Claude Code, Antigravity SDK veya yerel Ollama'ya metin görevi gönderir.
  Farklı modeller aynı anda çalışabilir. **Görevler** listesi durumu, son adımı, yanıtı ve süreyi gösterir.
  Yanıtı açtığınızda isteğe bağlı JSON doğrulamasının sonucunu da görebilirsiniz.
- **İstemci takibi:** Codex, Claude Code ve Antigravity oturumları, proje için etkinleştirilen bağlayıcılarla
  **Görevler** listesine durum bildirimleri gönderebilir. [İstemci kurulumu](quota-service/README.md#track-client-sessions).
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

Kota okuma komutları (`/usage`, `rateLimits/read` ve `agy usage`) model kotası kullanmaz. **Yorumla** ve
**Prompt yaz** bölümlerinden Codex'e gönderilen istekler Codex kotasını kullanır.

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
| Panel seçenekleri | Kullanılan / kalan gösterimi, uyarı ve kritik eşikleri, tükenme tahmini, varsayılan Antigravity grubu, yapay zekâ yorumu ve varsayılan model (Codex veya Ollama) |
| Data source sorgusu | Veri türü (güncel kota tablosu / geçmiş zaman serisi), sağlayıcı, grup (`$degisken` alabilir) ve sağlayıcı başına yenileme aralığı |
| Data source değişken sorgusu | `providers`, `groups(antigravity)` |
| Servis ortam değişkenleri | Port, yenileme aralıkları, `AI_BACKEND`, `OLLAMA_URL`, `OLLAMA_MODEL` ([liste](quota-service/README.md#configuration-environment-variables)) |

Yenileme aralığını değiştirmek için **AI kota durumu → Edit → Queries → Güncel kota** altında ilgili sağlayıcının
kaydırıcısını **1–60 dakika** arasında ayarlayın. Pano kaydedilince seçim de saklanır. Servis, süre dolduktan sonra
gelen ilk pano sorgusunda CLI'ı çalıştırır.

### Görev demosu

1. Panelde **Prompt yaz** bölümünü açın ve modeli seçin.
2. `Bir Grafana panelini daha okunur hâle getirmek için üç kısa öneri yaz.` promptunu yazın.
3. **JSON çıktısını doğrula** seçeneğini açın. `oneriler` liste alanını ve `3` öğe sayısını kullanın.
4. **Promptu gönder** düğmesine basın. İş sürerken farklı bir model seçip ikinci bir prompt gönderebilirsiniz.
5. **Görevler** listesinde **Yanıt hazır** durumundaki satırı açın. Yanıtla birlikte süre ve sağlanan koşul sayısı görünür.

Görevler SQLite'a kaydedilir ve pano yeniden açıldığında da görünür. Her model aynı anda bir istek işler.
Panelden Antigravity'ye görev göndermek için [SDK ve Gemini API anahtarı](quota-service/README.md#task-models) gerekir.

## Testler

```bash
cd quota-service && npm test                 # 38 test: CLI, tahmin, önbellek, HTTP, yapay zekâ ve görev takibi
cd sen0415-quota-panel && npm run test:ci     # 15 test: veri modeli, AI sorusu, görev formu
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
| **AI** | Panel, Grafana verisinden bir kota yorumu istiyor. Tükenme tahmini açıklanabilir bir formülle hesaplanıyor. Kullanıcı ayrıca Codex veya Ollama'ya görev gönderip yanıt süresini ve JSON doğrulama sonucunu görebiliyor. |
| **GitHub (1)** | https://github.com/Ahmetdoesreal/Grafana-AI-Overview |
| **Documentation (1)** | Bu README ve [servis README'si](quota-service/README.md) |
| **Test (1)** | 61 otomatik test (servis, panel, data source) |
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
- [x] Kota servisi ve başlatma betiği (`quota-service/`, `start.sh`)
- [x] Adlarımızın göründüğü ekran görüntüsü: `teslim/`
- [x] GitHub bağlantısı
- [x] 1–2 dakikalık demo videosu: [teslim/demo-video.mp4](teslim/demo-video.mp4) (altyazılı, sessiz)
- [ ] Yeni AI görev bölümünü [çekim planına](teslim/demo-senaryosu.md) göre kaydedip demo videosuna ekle.
- [ ] **İki grup üyesi de** aynı dosyaları ayrı ayrı yükleyecek ve grup üyelerini belirtecek.
