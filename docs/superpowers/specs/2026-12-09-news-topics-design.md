# finducosmos — Gündemden Konu Seçimi (Tasarım)

Tarih: 2026-12-09 · Durum: onaylandı, plan bekliyor

## 1. Amaç

Bot bugün konuyu kendisi seçiyor. Resmi de NASA Image Library'den arıyor. Bu yüzden gündemdeki haberleri kaçırıyor. Örneğin Roman'ın ilk görüntüleri 7 Aralık'ta yayınlandı ama kütüphanede yoktu; postu elle hazırlamak gerekti.

Yeni davranış şöyle olacak:
- Her gün son 5 günün NASA haberlerine bakılacak.
- Türkiye'deki genel izleyici için gerçekten ilgi çekici ve görsel bir haber varsa post o habere dair olacak.
- Metin ve resimler haber yazısının kendisinden gelecek.
- Güçlü bir haber yoksa bot bugünkü gibi zamansız bir konu seçecek.

Kaynak yalnızca NASA olacak (kullanıcı kararı). ESA, Google Trends ve YouTube kapsam dışı.

## 2. Haber listesi — `src/news.ts` (yeni)

- **Kaynak:** `https://www.nasa.gov/feed/` (WordPress RSS). Her sayfada 10 haber var; `?paged=2` ve `?paged=3` ile en fazla 30 haber alınır.
- **Tarih penceresi:** `pubDate` değeri son 5 gün içinde olan haberler tutulur; daha eski haber gelince sayfalama durur.
- **Her haber için alınanlar:**
  - `title`
  - `link`
  - `pubDate`
  - `category` listesi
  - `summary`: `description` alanından, HTML'i temizlenmiş haliyle, en fazla 400 karakter
  - `html`: `content:encoded` alanı, yani haber yazısının tam HTML'i
- **Elenenler:** Başlığı `APOD:` ile başlayan haberler elenir; APOD zaten ayrı yoldan geliyor.
- **İstemci:** Diğer istemciler gibi enjekte edilebilir (`fetchFn`), `withRetry` ile ve 30 saniye zaman aşımıyla çalışır.
- **Hata:** Akış alınamazsa boş liste döner ve bir uyarı yazılır. O günün postu bu yüzden kaybolmaz.

## 3. Konu seçimi — `src/topic.ts`, `src/schemas.ts`, `src/types.ts`

`TopicChoice` ve `TopicSchema` yapılarına `newsUrl` alanı eklenir. Bu alan ya `null` olur ya da seçilen haberin `link` değeri olur; APOD'daki `useApod` gibi çalışır.

`pickTopic` artık `news` listesini de alır. Kullanıcı mesajına numaralı bir haber listesi eklenir: başlık, tarih, kategoriler ve özet.

SYSTEM metnine şu kural eklenir: "Listede Türk genel izleyicisi için gerçekten ilgi çekici, görsel bir haber varsa (yeni bir görüntü, keşif, fırlatma veya iniş, rekor) onu seç. Post olmayacak haberleri seçme: ihaleler, sözleşmeler, seminerler, etkinlik duyuruları, bulmacalar, personel haberleri ve görseli olmayan politika haberleri. Uygun haber yoksa `newsUrl: null` ver ve zamansız bir konu seç."

Kategori kuralı (dünkü kategori yasak) ve tekrar kuralı (son başlıklar) aynen geçerli kalır. Bir haber, kategori kuralına takılırsa o gün seçilmez.

`pickTopic` ayrıca şunu doğrular: `newsUrl` listede olmayan bir link ise `TopicRuleError` fırlatır.

## 4. Kaynak — `src/sources.ts`

`findSource` fonksiyonu `newsUrl` doluysa `news` listesindeki habere gider. Bu yol APOD yolunun yanında durur.

- **Metin:** `html` alanından şunlar çıkarılıp `stripHtml` uygulanır: `figure`, `script`, `style` ve video gömmeleri. Sonuç en az `MIN_TEXT` uzunluğunda olmalıdır.
- **Resimler:** `html` içindeki `<figure>` öğeleri taranır.
  - `src` adresi `assets.science.nasa.gov`, `images-assets.nasa.gov` ya da `www.nasa.gov/wp-content` altında olan resimler alınır.
  - YouTube, deepzoom ve diğer gömmeler atlanır.
  - `dynamicimage` adreslerinde sorgu kısmı `?w=2400` yapılır; böylece büyük boy indirilir.
- **Kredi:** `figcaption` içindeki `Credit:` satırından alınır ve `cleanCredit` ile temizlenir. Altyazı yoksa ya da kredi satırı bulunamazsa kredi `NASA` olur, çünkü yukarıdaki kurala göre resim NASA'nın kendi sunucusundan gelmektedir.
- **Telif:** `hasThirdPartyRights(figcaption)` doğruysa resim atlanır. Bu, bugünkü kuralın aynısıdır.
- **Kapak:** `bigEnough` kontrolünü (kısa kenarı en az 720 piksel) geçen ilk resim kapak olur.
- **İkinci deneme:** Haberin linki `excludeUrls` içindeyse (kapak resmi incelemede reddedildiyse) `null` döner; haberin ikinci bir kaynağı yoktur.
- **Hiç resim kullanılamazsa:** `null` döner ve döngü bir sonraki konuya geçer; bu da bugünkü davranıştır.
- **`SourceMaterial` değerleri:**
  - `sourceUrl` = haberin linki
  - `text` = haber metni
  - `credit` = kapak resminin kredisi
  - `extraPictures` (yeni, isteğe bağlı) = kapak dışındaki kullanılabilir resimler. Her biri için `{ id, title, description, credit, url, image }` tutulur. `description` alanı figcaption metnidir.

## 5. Kart resimleri — `src/pictures.ts`

`chooseSlidePictures` her slayt için bir aday listesi hazırlar. `source.extraPictures` doluysa bu resimler kütüphane aramasının sonuçlarından önce, her slaydın aday listesine eklenir; kimlikleri `NEWS-1`, `NEWS-2` biçimindedir. Resim editörünün talimatı ve tekrar kullanma kuralları değişmez.

Bu sıralama, Roman'da yaşanan hatayı önler: metin Samanyolu'ndan bahsederken kartta Karina görünüyordu, çünkü doğru resim aday listesinde yoktu.

## 6. Akış — `src/pipeline.ts`

`runDailyPipeline`, APOD'un hemen yanında bir kez `fetchNews` çağırır ve sonucu her `pickTopic` denemesine verir.

Bir haber denemesi başarısız olursa haberin başlığı `tried` listesine girer. Sonraki denemede seçici o haberi görmez ya da zamansız bir konuya geçer.

`PipelineDeps` yapısına `news: () => Promise<NewsItem[]>` eklenir. `main.ts` bunu bağlar.

`content.json` dosyasındaki `topic` kaydında `newsUrl` görünür. Issue gövdesindeki kaynak linki haberin kendisidir.

## 7. Değişmeyenler

Metin yazımı ve doğrulama, kart tasarımı, inceleme, yayınlama, geçmiş kaydı ve `redo` aynı kalır. Doğrulayıcı metni yine yalnızca kaynak metne, yani haber metnine göre kontrol eder.

## 8. Test

- `news.test.ts`: Kayıtlı bir RSS örneğiyle alanların ayrıştırılması, 5 günlük pencere, sayfalamanın durması, APOD'un elenmesi ve akış hatasında boş liste dönmesi.
- `topic.test.ts`: Haber listesinin isteme girmesi, listede olmayan bir `newsUrl` için `TopicRuleError` fırlatılması ve `newsUrl: null` yolu.
- `sources.test.ts`: Kayıtlı bir `content:encoded` örneğiyle şunlar sınanır:
  - metnin figürlerden temizlenmesi
  - yalnızca NASA sunucusundaki resimlerin alınması
  - `?w=2400` dönüşümü
  - `Credit:` ayrıştırması ve kredi bulunamazsa `NASA` kullanılması
  - CC BY / © altyazılı resmin atlanması
  - küçük resmin elenmesi
- `pictures.test.ts`: `extraPictures` resimlerinin aday listesinin başına `NEWS-n` kimliğiyle girmesi.
- `pipeline.test.ts`: Haber seçilen bir gün için uçtan uca test (sahte `news`, `nasa`, `askJson`, `render`). Ayrıca akış hatasında zamansız konuya düşüldüğü sınanır.

## 9. Kapsam dışı

- ESA/Webb haberleri
- Türkiye'ye özgü trend sinyalleri (Google Trends, YouTube)
- Aynı gün birden fazla post

Zamanlama (16:07 / 18:07 / 20:07) aynı kalır.
