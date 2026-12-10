# finducosmos — Günlük Reel (Tasarım)

Tarih: 2026-12-10 · Durum: onaylandı, plan bekliyor

## 1. Amaç

Bot her gün bir carousel hazırlıyor ve manuel modda bir GitHub issue açıyor. Aynı içeriğin dikey bir Reel videosu da hazırlanacak ve issue'ya eklenecek. Paylaşımı kullanıcı elle yapacak, böylece Instagram'ın müzik kütüphanesini de ekleyebilecek.

Örnek Reel: `~/Documents/Videolar/finducosmos-reel-ornek` (10 Aralık gönderisinden, 26 sn). Kullanıcı bu örneği beğendi; görünüm buradan alınır.

Kullanıcı kararları:
- Reel cümlelerini yazar üretir ve bu cümleler doğruluk kontrolünden geçer.
- Video bir GitHub Release dosyası olarak teslim edilir, repoya commit edilmez.
- Yalnızca manuel mod kapsamda. instagram modunda otomatik Reel gönderimi sonra eklenebilir.

## 2. Reel cümleleri: `src/schemas.ts`, `src/write.ts`, `src/verify.ts`

- **Şema:** Her slayta `reel: string[]` eklenir. Bunlar 1–3 kısa Türkçe cümledir ve slaytın gövdesini Reel'de sırayla anlatır. Her cümle en fazla 50 karakter olur ve emoji içermez. Bir kelime `*yıldızla*` vurgulanabilir; bu, kapak başlığındaki kuralla aynıdır. Cümlelerin metni slayt gövdesinden alınır: yeni bir bilgi eklenmez, yalnızca kısaltılır ve bölünür.
- **Yazar:** Yeni bir Claude çağrısı eklenmez; mevcut çağrının SYSTEM metnine kısa bir REEL bölümü eklenir.
- **Biçim kuralları (`shapeProblems`):** Cümle sayısı 1–3 dışında olursa ya da bir cümle 50 karakteri aşarsa bu **fatal olmayan** bir sorun sayılır. Bir kez yeniden yazdırılır. Yine tutmazsa `normalizeReel` devreye girer: slayt gövdesini cümlelere böler ve en fazla 3 cümle alır. Bu yüzden gün düşmez. Hiç `reel` alanı gelmezse bu bir sorun sayılmaz; doğrudan gövdeden üretilir.
- **Doğrulama:** `verifyCarousel` kontrol edilecek cümlelere Reel cümlelerini de ekler. Desteklenmeyen bir Reel cümlesi, diğer cümleler gibi yeniden yazma döngüsüne girer.
- **Geriye uyum:** Eski `content.json` dosyalarında `reel` alanı yoktur. Okunurken eksikse `normalizeReel` gövdeden üretir; bu durum `redo` için gereklidir.

## 3. Video: `src/render/reel.ts` (yeni)

`editorial.ts`'in kart HTML'i ürettiği yöntemle, her gün için geçici bir HyperFrames projesi yazılır ve `hyperframes render` ile MP4'e çevrilir.

- **Proje klasörü:** `posts/<tarih>/reel/`. Bu klasör `.gitignore`'a eklenir. İçinde şunlar bulunur: `index.html`, `compositions/*.html`, `assets/img/*.jpg`, `assets/fonts/*.woff2` (`@fontsource` paketlerinden kopyalanır) ve `assets/img/logo.png` (`assets/logo-cosmos.png`'den).
- **Sahneler** (örnekteki gibi, 1080×1920 ve 30 fps):
  1. **Kapak:** Kapak görseli tam ekran ve yavaş bir yatay kaydırmayla gelir. Kapak başlığı ilk karede ekranda olur; vurgulu kelime altın italik yazılır. En üstte `FINDUCOSMOS`, altta kategori adı yer alır.
  2. **Her slayt için bir sahne:** Varsa slaytın başlığı (heading) gösterilir. Reel cümleleri ekrana sırayla gelir; her yeni cümle bir öncekinin yerine geçer. Görsel o slaytın carousel'deki seçimidir: `own` ise kendi resmi, `whole` ise kapak görselinin tamamı, `detail` ise kapak görseline yakınlaşıp tamamına geri çekilme. Sahnelerin girişleri sırayla değişir: aşağıdan açılma, geri çekilme, soldan silme.
  3. **Kapanış:** Logo (daireye kırpılmış), `finducosmos`, `Kaydet & takip et → @finducosmos` ve görsel kaynakları.
- **Süreler:** Her cümle `max(1.6, 0.6 + 0.3 × kelime)` saniye sürer. Kapak `max(3.5, 0.6 + 0.3 × kelime)` saniye, kapanış 3.5 saniyedir. Toplam süre genelde 20–30 saniye olur; 45 saniyeyi aşarsa cümle süreleri orantılı olarak kısaltılır.
- **Görsel hazırlığı:** Görseller dikey kadraj için `height: 1920px` ile kaplanır, `width` görsel oranından hesaplanır. Kaydırma miktarı, görselin kadrajdan taşan genişliğiyle sınırlanır, böylece kenar boşluğu görünmez.
- **Güvenli alan:** Bütün yazılar x 120–880 ve y 288–1248 aralığında kalır.
- **Render:** `npx hyperframes render --quality looks --crf 26 --max-bitrate 8M -o reel.mp4`, proje klasöründe çalıştırılır. Çıktı hedefi 15 MB altıdır. Render süresi 120 saniyeyi aşarsa iş iptal edilir.
- **Bağımlılık:** `hyperframes` npm paketi `devDependencies` değil `dependencies`'e, sabit sürümle (`0.10.30`, Apache-2.0) eklenir. Render, FFmpeg ve chrome-headless-shell kullanır. Chrome'u CLI ilk çalıştırmada kendisi indirir.
- **Arayüz:**
  ```ts
  export interface ReelInput { content: CarouselContent; category: Category; credit: string; image: Buffer; slidePictures?: SlidePicture[] }
  export function reelPlan(input: ReelInput): ReelPlan            // saf: sahneler, süreler, metinler
  export function reelProjectFiles(plan: ReelPlan): Record<string, string | Buffer> // saf: yazılacak dosyalar
  export async function renderReel(input: ReelInput, outDir: string, run?: RunCommand): Promise<string> // mp4 yolu
  ```

## 4. Teslim: `src/release.ts` (yeni), `src/pipeline.ts`, `src/redo.ts`

- **Release istemcisi:** `createReleaseClient({ repo, token, fetchFn })`, `GITHUB_TOKEN` ile çalışır; `contents: write` izni zaten tanımlı. `reels` etiketli tek bir release kullanılır. Yoksa oluşturulur (`prerelease: true`, gövdesi: "Günlük Reel videoları"). `uploadAsset(name, file)` aynı adlı bir dosya varsa önce onu siler, sonra yenisini yükler ve `browser_download_url` döner. `withRetry` ve zaman aşımı mevcut istemcilerdeki gibidir.
- **Pipeline:** Kartlar ve `content.json` hazırlandıktan sonra `makeReel` çağrılır. `makeReel` ya `{ ok: true, file }` ya da `{ ok: false, error }` döner; asla hata fırlatmaz. Canlı manuel çalıştırmada video `reel-<tarih>.mp4` adıyla yüklenir. Yükleme hatası da `{ ok: false }` sayılır. Bilinçli olarak, Reel'in başarısız olması carousel'i durdurmaz.
- **Issue:** `issueBody`'ye isteğe bağlı bir `reel` parametresi eklenir.
  - Başarılıysa bir "### Reel" bölümü eklenir: indirme linki ve paylaşım adımları ("Videoyu indir → Instagram → + → Reel → videoyu seç → müzik ekle → caption'ı yapıştır"). Caption, carousel'inkiyle aynıdır.
  - Başarısızsa şu not eklenir: "> ⚠️ Reel üretilemedi: <neden>. Carousel'i her zamanki gibi paylaşabilirsin."
- **Dry run:** Video yalnızca `posts/<tarih>/reel.mp4` olarak üretilir ve workflow artifact'ına girer (`posts/` zaten yükleniyor). Release'e yükleme yapılmaz. `reel.mp4` dosyası `.gitignore`'a eklenir.
- **Redo:** `redoDay` Reel'i de yeniden üretir ve aynı adla yükler; eski dosya silinir. Issue de güncellenir.
- **PipelineDeps:** İsteğe bağlı olarak `renderReel?: typeof renderReel` ve `releases?: ReleaseClient | null` eklenir. `renderReel` yoksa Reel adımı atlanır ve issue'da Reel bölümü olmaz; bu, mevcut testlerin değişmeden geçmesini sağlar. `releases` yalnızca canlı manuel çalıştırmada gerekir; orada eksikse `{ ok: false }` sayılır.

## 5. CI: `.github/workflows/daily.yml`

- `npm ci`'den sonra `sudo apt-get install -y ffmpeg` adımı eklenir.
- `timeout-minutes` 20'den 30'a çıkar.
- Artifact adımında değişiklik yok.

## 6. Hata durumları

| Durum | Sonuç |
| --- | --- |
| Reel cümleleri kurallara uymuyor | Bir kez yeniden yazılır, sonra gövdeden bölünür |
| Reel cümlesi doğrulanmıyor | Mevcut yeniden yazma döngüsü (en fazla 3) |
| Render hatası ya da zaman aşımı | Issue'da uyarı notu, carousel normal |
| Release yükleme hatası | Issue'da uyarı notu, carousel normal |
| Eski `content.json` (`reel` yok) | Gövdeden üretilir |

## 7. Test (vitest)

- `write.test`: Reel kuralları (`shapeProblems`), `normalizeReel` ve SYSTEM metninde REEL bölümünün bulunması.
- `verify.test`: Reel cümlelerinin kontrol listesine girmesi.
- `reel.test`: `reelPlan` süreleri (en kısa süre, 45 saniye sınırı), resim seçimi (`own`, `whole`, `detail`), `reelProjectFiles`'ın ürettiği HTML'de bütün cümlelerin, güvenli alan değerlerinin ve kaçışlanmış metnin bulunması, `renderReel`'in sahte `run` ile doğru komutu çağırması.
- `release.test`: Release'in yoksa oluşturulması, aynı adlı dosyanın silinip yeniden yüklenmesi, HTTP hatası.
- `pipeline.test`: Reel başarılıysa issue'da link olması, başarısızsa uyarı olması ve carousel'in yine hazırlanması, dry run'da yükleme yapılmaması.
- Gerçek render yerelde bir kez ve CI'da dry run ile doğrulanır.

## 8. Kapsam dışı

- instagram modunda otomatik Reel gönderimi.
- Müzik ve ses efekti.
- Seslendirme ve altyazı.
