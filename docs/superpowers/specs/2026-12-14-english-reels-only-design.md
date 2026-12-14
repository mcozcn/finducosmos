# finducosmos — İngilizce, yalnızca Reels (Tasarım)

Tarih: 2026-12-14 · Durum: kullanıcı onayı bekliyor

## 1. Amaç

Türkiye'den yeterli etkileşim gelmedi. Bundan sonra:

- Bot İngilizce içerik üretir.
- Günün tek ürünü bir dikey Reel'dir. Carousel gönderileri iptal edilir.
- Reel'in yazı tasarımı uzay içeriğine uygun, kendine ait bir görünüme kavuşur. Bugünkü serif-italik, altın vurgulu, harf aralığı açık büyük harf etiketli şablon görünüm (tipik "AI slop") bırakılır.

### Kullanıcı kararları

- Geçiş bitene kadar zamanlanmış çalışma durdurulur. Bu yapıldı: `ENABLE_SCHEDULE=false` (2026-12-14). Geçiş bitince yeniden açılır.
- Paylaşım elle yapılır. Bot GitHub issue'da videoyu ve açıklamayı verir, kullanıcı telefondan paylaşır.
- Reel yapısı bugünkü gibi kalır: kapak başlığı, 2-3 sahne, kapanış. Süre yaklaşık 25-30 sn, en fazla 45 sn.
- Çalışma saati aynı kalır: cron `7 13,15,17 * * *`.
- Yazılar alt ortada kalır, altyazı gibi. Bu 2026-12-11'de onaylandı (`64fcbc4`). Yeni tasarım konumu değil, tipografiyi değiştirir.

### Kapsam dışı

- Otomatik Instagram paylaşımı (Reel ya da carousel).
- Müzik ve ses.
- Eski Türkçe gönderilerin İngilizceye çevrilmesi.

## 2. Dil: her şey İngilizce

### Değişen prompt'lar ve alanlar

| Dosya | Değişiklik |
| --- | --- |
| `src/topic.ts`, `src/schemas.ts` | "Turkish-language page" yerine "English-language Instagram page about space and astronomy". `titleTr` alanının adı `title` olur ve İngilizce yazılır. Tekrar kontrolündeki `toLocaleLowerCase("tr")` yerine `toLowerCase()` kullanılır. `history.json`'daki eski Türkçe başlıklar okunmaya devam eder; yalnızca konu tekrarını önlemek için kullanılırlar. |
| `src/write.ts` | İngilizce, kısa ve konuşur gibi yazılır. Klişe listesi İngilizceye çevrilir: "mysteries of the universe", "mind-blowing", "incredible journey", "you won't believe" yasaktır. Yazar artık carousel değil, Reel yazar (bkz. §3). |
| `src/verify.ts` | "English Instagram Reel text against an English NASA source text". Türkçe sayı biçimi notu kaldırılır. Birim çevirisi ve yuvarlama serbestliği kalır. |
| `src/pictures.ts` | "picture editor of an English Instagram Reel". |
| `src/review.ts` | Bkz. §4. Sorunlar issue'da gösterildiği için Türkçe yazılır. |
| `src/caption.ts` | Altbilgi `📷 <kredi>` · `Source: <url>` · `Follow for a new piece of the universe every day → @finducosmos`. `CORE_HASHTAGS = ["space", "astronomy", "nasa", "universe", "astrophotography"]`. Hashtag'ler yalnızca İngilizcedir. Büyük-küçük harf karşılaştırması `"en"` ile yapılır. |
| `src/types.ts` | `CATEGORY_LABEL_TR`'nin yanına video için `CATEGORY_LABEL_EN` eklenir: `Solar System`, `Stars & Galaxies`, `Black Holes`, `Missions & History`, `Scale`, `Picture of the Day`. Issue başlığı Türkçe etiketi kullanmaya devam eder. |
| `src/render/reel.ts` | `<html lang="en">`. Kapanış metinleri İngilizce olur (bkz. §5). |

GitHub issue'ları Türkçe kalır, çünkü onları kullanıcı okur.

## 3. İçerik: carousel yerine Reel

### Şema (`src/schemas.ts`)

`CarouselSchema` → `ReelSchema`, `CarouselContent` → `ReelContent`.

```ts
{
  title: string,     // kapak kancası, en fazla 60 karakter; tam olarak bir kelime *yıldızla* vurgulanır
  subject: string,   // kapakta gösterilen nesne/görev etiketi, en fazla 32 karakter, ör. "Crab Nebula · M1", "Europa Clipper"
  scenes: Array<{    // 2 ya da 3 sahne: setup, turn, payoff
    label: string,             // 1-3 kelimelik sahne adı, ör. "Same mirror"
    lines: string[],           // ekranda tek tek çıkan 1-3 satır, her biri en fazla 50 karakter, sahne başına en fazla bir *vurgu*
    imageQueriesEn: string[],  // 2-3 NASA Image Library araması (bugünkü kural)
  }>,
  caption: string,   // 300-900 karakter, hashtag yok, sahneleri tekrarlamaz, bir soruyla biter
  hashtags: string[] // 3 konuya özgü etiket, '#' olmadan, İngilizce; açıklamaya #space #nasa eklenir, toplam en fazla 5 (Instagram kuralı)
}
```

- **Kaldırılanlar:** Slayt `body` alanı (180 karakterlik uzun metin) kaldırılır. Hikaye artık doğrudan satırlarla anlatılır. Ayrı `reel` alanı da kalkar, çünkü `lines` onun yerini alır.
- **Biçim kuralları:** Satır sayısı, uzunluk, vurgu sayısı ve emoji `shapeProblems` ile kontrol edilir.
  - Bugünkü gibi bir kez yeniden yazdırılır.
  - Yine tutmazsa `WriteError` fırlatılır ve sonraki konuya geçilir.
  - Artık gövde olmadığı için gövdeden satır üretme yedeği (`normalizeReel`) kalkar.
- **Doğruluk kontrolü:** `title`, `subject`, her sahnenin `label — line` metni ve `caption` kontrol edilir.

### Yazar prompt'u (`src/write.ts`)

Hikaye kuralları bugünkü gibidir: kancalı kapak, setup → turn → payoff, kapağın sözü tutulur. Bunlara Reel'e özgü kurallar eklenir:

- **Satır uzunluğu:** Her satır yaklaşık 2 saniyede okunur. Tek bir fikir taşır, yarım cümleyle bitmez.
- **Sayılar:** Kaynaktaki somut sayılar ve adlar satırda kalır. "Hubble'dan 100 kat geniş" gibi bir bilgi soyut bir ifadeye çevrilmez.
- **`subject`:** Kaynakta geçen resmi adı kullanır. Kaynakta yoksa katalog numarası uydurulmaz.

`src/redo.ts` ve eski `content.json` dosyaları: §6.

## 4. Kontrol: kartlar yerine Reel kareleri

- **Kalkanlar:** Carousel kartlarının çizimi (`src/render/render.ts` ve `src/render/editorial.ts`'in kart HTML'i) kaldırılır. `emphasize` ve `escapeHtml` gibi ortak yardımcılar `reel.ts`'e ya da küçük bir `src/render/text.ts`'e taşınır.
- **Akış:** `illustrate` şu sırayla çalışır:
  1. Sahne görsellerini seçer (bugünkü `chooseSlidePictures`).
  2. Reel'i render eder.
  3. Her sahnenin ortasından ve kapaktan birer kare alır: `ffmpeg -ss <t> -frames:v 1`, 540×960 JPG.
  4. `reviewFrames` bu karelere bakar.
- **Gözden geçirici neye bakar:** bozuk ya da eksik harf, taşan veya kesilen yazı, yazıyı okunmaz yapan görsel, konuyla ilgisiz ya da hatalı görsel (bugünkü `coverPictureBad` / `badPictureCards` mantığı).
- **Reddedilen görsel:** Reddedilen sahne görseli bir sonraki seçenekle değiştirilir, Reel bir kez daha render edilir ve tekrar kontrol edilir. Bu, bugünkü akışın aynısıdır.
- **Kontrol hatası:** Kontrolün kendisi çalışmazsa gün düşmez; issue'da "otomatik kontrol yapılamadı" uyarısı çıkar.

### Render hatası

Reel artık günün tek ürünüdür.

- `makeReel` hata yutmayı bırakır: render bir kez yeniden denenir (180 sn zaman aşımı korunur).
- İkinci deneme de olmazsa çalışma hata ile biter. "Carousel'i yine paylaş" mesajı kalkar.
- CI'daki `continue-on-error: true` (ffmpeg ve `hyperframes browser ensure` adımları) kaldırılır, çünkü bu adımlar artık zorunlu.

## 5. Yazı tasarımı

### Yön: "gözlem kaydı"

Gözlemevi kayıtları ve görev belgelerinin sade, teknik dili esas alınır. Görsel her zaman başroldedir. Yazı küçük, net ve kendinden emin durur; süslemez.

İki aile kullanılır:

- **Archivo (değişken, `wdth` 62–125 + `wght`)** — ana metin ve başlıklar. Paket `@fontsource-variable/archivo`, dosya `archivo-latin-wdth-normal.woff2`. Dar genişlik başlıklara yoğunluk verir, geniş genişlik marka adına verir. Tek dosya hepsini taşır.
- **IBM Plex Mono** — yalnızca veri gibi duran küçük etiketler: nesne adı, sahne sayacı, kredi. Paket `@fontsource/ibm-plex-mono`, 400 ve 500.

`@fontsource/instrument-serif` ve `@fontsource/inter-tight` bağımlılıklardan çıkar.

### Renk

- **Zemin:** `#06070b`.
- **Ana metin:** `#eef1f5` (hafif soğuk beyaz).
- **İkincil metin:** `rgba(238,241,245,0.62)`.
- **Vurgu rengi yok.** Altın `#f1d7a6` kalkar. Vurgulu kelime aynı renkte, kalın yazılır: Archivo `wght` 400 → 700.
- **Perde:** Alttaki koyu geçiş yalnızca yazının arkasında kalır, nötr siyahtır (`#06070b`). Kadrajın üst %62'si temiz bırakılır. Üstteki geçiş kalkar; marka adını küçük bir `text-shadow` okutur.

### Kapak (ilk kare küçük resim olur)

| Öğe | Yazı | Boyut | Konum |
| --- | --- | --- | --- |
| Marka | Archivo `wdth 125`, `wght 600`, küçük harf `finducosmos` | 30px | üst orta, y 300 |
| Nesne etiketi (`subject`) | Plex Mono 500, olduğu gibi (büyük harfe çevrilmez), harf aralığı 0.02em, ikincil renk | 30px | başlığın hemen üstü |
| Başlık | Archivo `wdth 82`, `wght 600`, satır aralığı 1.0, harf aralığı −0.015em; vurgu `wght 800` | 100px | alt orta; en fazla 3 satır, alt kenarı y 1660 |
| Kategori | Plex Mono 400, ikincil renk | 24px | y 1720 (bugünkü kredi satırı) |

### Sahneler

| Öğe | Yazı | Boyut | Konum |
| --- | --- | --- | --- |
| Sahne sayacı ve adı | Plex Mono 500, ör. `02/03  Same mirror`, ikincil renk | 28px | satır bloğunun 64px üstü |
| Satırlar | Archivo `wdth 100`, `wght 400`, satır aralığı 1.08; vurgu `wght 700` | 76px | alt orta, blok y 1690'da biter (bugünkü hesap) |
| Kredi | Plex Mono 400, ör. `Image · NASA/ESA`, ikincil renk | 22px | y 1720 |

- Uzun satırlar için bugünkü boyut kademesi korunur: 76 / 62 / 52px. Eşik hesapları yeni yazı tipine göre ayarlanır.

### Kapanış

- Logo (bugünkü gibi daire).
- `finducosmos`: Archivo `wdth 125`, `wght 600`, 84px.
- `Follow for a new piece of the universe every day`: Archivo 400, 36px, ikincil renk.
- `Images · <krediler>`: Plex Mono, 22px.

### Hareket

- **Satırlar:** Bugünkü maskeden yükselme kalır (0.45 sn, `power4.out`).
- **Etiketler:** Mono etiketler 0.3 sn'de belirir. Yazı makinesi efekti ve karakter karakter açılma yoktur.
- **Kapak başlığı:** Kapak başlığı ilk karede tam görünür (bugünkü kural).
- **Görsel hareketleri ve sahne geçişleri:** Kaydırma, itme, geri çekilme, sığdırma ve sahne girişleri değişmez.

### Yasak listesi (anti-slop)

- **Yazı tipleri:** Serif italik vurgu yok. Orbitron, Space Grotesk, Space Mono, Exo, Audiowide gibi "uzay" yazı tipleri kullanılmaz.
- **Renk ve efekt:** Altın, mor-pembe neon ya da degrade yazı yok. Parlama (glow), yıldız parıltısı ve lens flare süslemesi yok.
- **Etiketler:** 0.06em'den geniş harf aralığı yok. Büyük harfle yazılmış "eyebrow" etiket yok.
- **Videoda emoji yok.**
- **Çerçeve:** Kenarlık, kart, cam (glassmorphism) kutu yok. Yazı doğrudan görselin üstündedir.

### Onay adımı

Uygulamanın ilk görevi bir "stil karesi" üretir. Kapak, bir sahne ve kapanıştan birer 1080×1920 kare çıkar; bunlar bir NASA görselinin üstünde, gerçek İngilizce örnek metinle hazırlanır. Kullanıcı bu kareleri onaylamadan diğer görevlere geçilmez.

## 6. Paylaşım, repo ve kalan parçalar

### Issue (`issueBody`)

- **Başlık:** `🎬 <tarih> · <title>`.
- **İçerik sırası:**
  1. Kontrol notları.
  2. "Nasıl paylaşılır": videoyu indir → Instagram → + → Reel → videoyu seç → istersen müzik ekle → açıklamayı yapıştır → paylaş → issue'yu kapat.
  3. Video linki.
  4. Açıklama (kopyalanabilir kutu).
  5. Kaynak.
- **Kartlar bölümü kalkar.**

### Commit ve video

- Repoya yalnızca `posts/<tarih>/content.json` ve `caption.txt` commit edilir.
- Video `reels` sürümüne `reel-<tarih>.mp4` olarak yüklenir (bugünkü gibi).

### Kaldırılan kod

- **Instagram modu:**
  - `src/instagram.ts` ve `publishCarousel` akışı silinir.
  - `PUBLISH_MODE` değişkeni ve `instagram` dalı silinir; yalnızca manuel akış kalır.
  - `src/refresh-token.ts` ile workflow'daki `IG_USER_ID` ve `IG_ACCESS_TOKEN` env'leri de kalkar.
  - Secret'lar GitHub'da durabilir; silinmeleri kullanıcıya kalır.
- **Kart render'ı:** `playwright` yalnızca kart render'ı için kullanılıyorsa bağımlılıktan çıkar. HyperFrames kendi Chrome'unu getirir.

### `redo_date`

- O günün kaydedilmiş `content.json`'unu okur, sahne görsellerini yeniden seçer, Reel'i yeniden üretip kontrol eder.
- Canlı çalışmada videoyu yeniden yükler ve issue'yu günceller.
- Yalnızca yeni biçimdeki (`scenes` alanı olan) günler desteklenir. Eski Türkçe gönderiler için açık bir hata verir: "eski carousel biçimi, redo desteklenmiyor".
- NASA Görsel Arşivi dışındaki (haber) kaynaklar için bugünkü kısıt kalkar. `content.json`'a kapak görselinin indirme adresi (`source.imageUrl`) yazılır ve redo bunu kullanır.

### Eski gönderiler ve dokümantasyon

- `posts/2026-12-04` … `2026-12-14` arşiv olarak kalır ve değiştirilmez.
- `history.json` aynen devam eder.
- README ve SETUP'taki carousel ve Instagram modu anlatımı, İngilizce ve yalnızca Reel akışına göre güncellenir.

## 7. Test ve kabul

- **Birim testleri:** Mevcut vitest testleri yeni şemaya göre güncellenir. Carousel ve Instagram testleri silinir. Yeni testler:
  - `ReelSchema` biçim kuralları;
  - `verify`'a giden cümle listesi;
  - `reviewFrames`'e giden kare listesi;
  - render bir kez başarısız olunca yeniden deneme, iki kez başarısız olunca çalışma hatası;
  - İngilizce açıklama altbilgisi ve hashtag'ler;
  - issue gövdesinde kart bölümü olmaması.
- **Render kontrolü:** Yerel e2e render'ı ve `hyperframes check` hatasız geçer.
- **CI dry run:** `workflow_dispatch` ile `dry_run=true` iki kez başarıyla çalışır: biri NASA Görsel Arşivi, biri haber kaynaklı konu. İndirilen videolardan alınan karelerde şunlar sağlanır:
  - yazılar alt ortada;
  - yasak listesinden hiçbir şey yok;
  - İngilizce metin taşmıyor.
- **Kullanıcı onayı:** Stil karesi (§5) ve ilk dry run videosu kullanıcıya gösterilir.
- **Geçişin bitişi:** Onaydan sonra `ENABLE_SCHEDULE=true` yapılır.
