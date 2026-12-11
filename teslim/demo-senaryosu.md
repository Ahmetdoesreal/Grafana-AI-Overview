# Demo videosu senaryosu (1 dk 50 sn)

Hedef: Ödevin istediği her şeyi tek çekimde göstermek. Eklenti Grafana'da yükleniyor, adlarımız görünüyor ve çalışıyor.
Videoda öne çıkarılacak bonuslar: data source eklentisi, panel seçenekleri ve etkileşim, AI ve bağımsız yenileme.

## Çekimden önce (videoya girmez)

1. **Servisi kısa aralıklarla başlat**, böylece bağımsız yenileme 2 dakikada görünür:

   ```bash
   cd quota-service
   CODEX_REFRESH_MIN=0.5 ANTIGRAVITY_REFRESH_MIN=1 CLAUDE_REFRESH_MIN=1.5 npm start
   ```

   (Normal aralıklar 5 / 10 / 15 dakikadır.)
2. Grafana'yı başlat: `cd sen0415-quota-panel && docker compose up -d`
3. Ekranı ikiye böl: **solda tarayıcı** (http://localhost:3000/d/ai-kota-monitoru), **sağda servisin terminali**.
4. Tarayıcıda panoyu bir kez açıp kapat; ilk okuma ~6 sn sürüyor, videoda bekleme olmasın.
5. Pano sağ üstünden yenileme aralığını **10s** yap.
6. Ekran kaydı: OBS Studio ya da GNOME'un ekran kaydı (Print Screen → video). 1920×1080, mikrofon açık.

> "Yorumla" her basışta Codex kotasından biraz harcar (~3 bin token). Prova sırasında 1–2 kez basmak yeter.
> Aynı veriyle 2 dakika içinde tekrar basılırsa yanıt önbellekten gelir ve "önbellekten" yazar; videoda yeni yanıt
> göstermek için son prova ile çekim arasında 2 dakika bekleyin.

## Çekim

| Süre | Ekranda | Söylenecek (örnek) |
|---|---|---|
| **0:00–0:10** | Pano tam ekran. İmleç alt köşedeki "Developed by Ahmet Deniz Sezgin & İrem Ayranpınar" satırında. | "Merhaba, biz Ahmet Deniz Sezgin ve İrem Ayranpınar. SEN0415 final projemiz: Claude, ChatGPT ve Antigravity kotalarını tek Grafana panosunda izleyen bir monitör." |
| **0:10–0:30** | Üç kartı sırayla göster. Codex haftalık satırındaki kırmızı "… civarı biter" yazısını işaret et. Bir çubuğun üzerine gel, hız ipucu açılsın. | "Her kartta 5 saatlik ve haftalık kullanım, sıfırlanmaya kalan süre ve son güncelleme var. Tahmini tek ölçümden yapıyoruz: pencerenin ne kadar süredir açık olduğu bilindiği için ortalama hız çıkıyor. Codex'in haftalık kotası bu hızla sıfırlanmadan bitiyor." |
| **0:30–0:40** | Antigravity kartındaki grup seçicisine tıkla. | "Antigravity'de model grubu seçilebiliyor. Gruplar doğrudan agy usage çıktısından geliyor." |
| **0:40–1:00** | Panelin "Edit" ekranını aç. "Gösterim"i **Kalan** yap, "Uyarı eşiği"ni 50'ye çek; kartların rengi değişsin. Sorgu editöründe Sağlayıcı ve Grup alanlarını göster. Kaydetmeden geri dön. | "Panel ayarları: kalan ya da kullanılan yüzde, renk eşikleri, tahmin ve AI. Veri, kendi yazdığımız data source eklentisinden geliyor. Sorguda sağlayıcı ve grup seçiliyor, veri tablo ya da zaman serisi olarak dönüyor." |
| **1:00–1:25** | **Yorumla (Codex'e sor)** butonuna bas. Yanıt gelince oku. Butonun yanındaki notu işaret et. | "En sevdiğimiz kısım: panel, Grafana'dan aldığı veriden soruyu kendisi hazırlıyor ve Codex'e soruyor. Yani kota monitörü, tavsiyeyi izlediği kotalardan birine soruyor ve bunu yaparken o kotadan biraz harcıyor. İstenirse yerel bir Ollama modeline de geçebiliyor." |
| **1:25–1:40** | Sağdaki terminali göster: `codex: kota okundu` satırları ~30 sn'de bir, `antigravity` dakikada bir, `claude` 1,5 dakikada bir geliyor. | "Her sağlayıcı kendi aralığında yenileniyor. Servis CLI'ları yalnızca Grafana sorduğunda ve aralık dolduğunda çalıştırıyor." |
| **1:40–1:50** | Tarayıcı sekmesini kapat. Terminalde yeni satır gelmediğini birkaç saniye göster. | "Pano kapanınca yeni sorgu başlamıyor. Kod ve kurulum GitHub'da. Teşekkürler." |

## Çekimden sonra

- Servisi normal aralıklarla yeniden başlat: `npm start`.
- Videoyu YouTube'a (liste dışı da olur) yüklerseniz bağlantıyı README'nin bonus tablosuna ekleyin (+1).
- Videoyu ve README'yi CATS'e ikiniz de ayrı ayrı yükleyin; grup üyelerini teslim metnine yazın.
