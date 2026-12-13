# Demo videosu çekim planı (1 dk 50 sn)

Videoda iki geliştiricinin adı, çalışan kota paneli, veri kaynağı ayarları, geçmiş grafiği ve **AI görev çalıştır** akışı görünür.

## Çekimden önce

1. Repo kökünde `./start.sh` çalıştır. [Panoyu](http://localhost:3000/d/ai-kota-monitoru) aç ve kota kartlarının dolmasını bekle.
2. **AI görev çalıştır** bölümünü aç. Giriş yapılmış **Codex** veya çalışır durumdaki yerel **Ollama** modelini seç.
3. `Bir Grafana panelini daha okunur hâle getirmek için üç kısa öneri yaz.` promptunu gir. **JSON çıktısını doğrula** seçeneğini aç, liste alanını `oneriler` ve öğe sayısını `3` bırak.
4. Bir kez prova yapıp yanıtın ve **2/2 koşul sağlandı** mesajının göründüğünü kontrol et. Codex her yeni görevde kota kullanır.
5. Çekimde model yavaş yanıt verirse **Çalışıyor…** durumunu birkaç saniye göster ve beklemenin kalan kısmını montajda kısalt.

## Çekim

| Süre | Ekranda | Söylenecek (örnek) |
|---|---|---|
| **0:00–0:12** | Grafana başlığını ve paneldeki **Ahmet Deniz Sezgin & İrem Ayranpınar** satırını göster. | “SEN0415 final projemiz, Claude, ChatGPT/Codex ve Antigravity kotalarını tek Grafana panosunda izliyor.” |
| **0:12–0:32** | Kota kartlarını, sıfırlanma süresini ve Antigravity grup seçicisini göster. | “Kartlarda 5 saatlik ve haftalık kota, sıfırlanma zamanı ve kullanım hızına göre tükenme tahmini var.” |
| **0:32–0:48** | Paneli düzenle. **Gösterim** seçeneğini değiştir, sorgu editöründe **Sağlayıcı** ve **Grup** alanlarını göster ve panoya dön. | “Kendi veri kaynağımız kota servisini okuyor ve Grafana’ya tablo veya zaman serisi olarak döndürüyor.” |
| **0:48–1:05** | **AI görev çalıştır** bölümünü aç. Promptu gir, modeli ve JSON doğrulamasını göster, görevi başlat. | “Panelden modele bir görev gönderebiliyoruz. Bu örnekte üç öneri istedik ve beklenen liste alanını belirledik.” |
| **1:05–1:30** | **Çalışıyor…**, ardından **Yanıt alındı**, süre ve **2/2 koşul sağlandı** mesajını göster. | “Yanıt gelince servis JSON biçimini ve listedeki öğe sayısını kontrol ediyor. İki koşulun da sağlandığını panelde görebiliyoruz.” |
| **1:30–1:50** | **Yorumla** alanını ve **Kalan kota geçmişi** grafiğini göster. | “Yorumla özelliği Grafana’daki kota verisini modele özetletiyor. Alttaki grafik de kaydedilen ölçümleri gösteriyor.” |

## Çekimden sonra

- Grafana başlığı, kota paneli ve iki geliştirici adı görünürken güncel bir ekran görüntüsü alın.
- Videonun 1–2 dakika olduğunu kontrol edip `teslim/demo-video.mp4` dosyasını yeni kayıtla güncelleyin.
- Her iki grup üyesi de aynı kaynakları, ekran görüntüsünü, videoyu ve GitHub bağlantısını CATS'e ayrı ayrı yüklesin. Teslim metninde grup üyelerini belirtin.
