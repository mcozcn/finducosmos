# Yapılacaklar

Kod `main`'de hazır (107/107 test). Mod: `manual` — bot her gün bir issue açar, paylaşımı sen yaparsın. Aşağıdakiler canlıya geçiş ve sonraki iyileştirmeler.
Ayrıntılı adımlar: [SETUP.md](SETUP.md) · Plan: [docs/superpowers/plans](docs/superpowers/plans/2026-11-20-daily-space-carousel.md)

## 1. Canlıya geçiş (sırayla)

- [x] Anahtarları al ve ekle: `CLAUDE_CODE_OAUTH_TOKEN`, `GEMINI_API_KEY`, `NASA_API_KEY` (SETUP.md §1, §4)
- [ ] (Yalnızca `instagram` modu) Meta uygulaması, `IG_USER_ID`, `IG_ACCESS_TOKEN`, `GH_PAT` (SETUP.md §2–3)
- [ ] `daily-post` workflow'unu `dry_run` işaretli çalıştır; artifact'taki kartlara ve `content.json`'a bak
- [ ] Dry run'da şunları doğrula:
  - [x] Claude çağrısı (`claude -p`, abonelik token'ı) CI'da çalışıyor (2026-12-04)
  - [ ] Gemini yedek görseli çalışıyor (`gemini-2.5-flash-image`, 3:4 oran, `inlineData` dönüyor) — büyük NASA görseli olmayan bir konuyla en az bir kez zorla
  - [ ] Kartlarda Türkçe karakterler ve fontlar CI'da da doğru
- [x] Repoyu public yap (Instagram görselleri herkese açık URL'den çeker)
- [ ] `dry_run` işaretsiz ilk çalıştırmayı elle tetikle; açılan issue'daki kartları ve caption'ı kontrol et, Instagram'da paylaş
- [ ] Repo değişkeni `ENABLE_SCHEDULE=true` → her gün 19:00'da yeni issue açılır

## 2. Sonra yapılabilecek iyileştirmeler (acil değil)

Son incelemede "bekleyebilir" olarak işaretlenenler. Hepsi yapıldı (2026-12-04).

Notlar: hashtag sayısı 8–12 dışındaysa bir kez yeniden yazdırılır; yine tutmazsa fazlası kırpılır, gün düşmez. Windows'ta testlerin geçmesi için pipeline'daki yol ayırıcı hatası da düzeltildi.

- [x] `pickTopic` kural ihlalinde (tekrar eden başlık vb.) günü düşürmek yerine 3 konu denemesi döngüsüne dahil et
- [x] Slayt sayısı / 180 karakter hatasını da doğrulama gibi bir kez yeniden yazdır
- [x] `withRetry`: 4xx gibi kalıcı hataları tekrar deneme; Gemini güvenlik engelinde sebebi (`finishReason`) hataya ekle
- [x] Atlanan NASA adayları için `console.warn` ile log
- [x] `stripHtml` HTML entity'lerini (`&amp;`, `&#39;`) çözsün
- [x] NASA asset eşleşmesi büyük/küçük harf duyarsız olsun (`.JPG`), `~large` önce denensin (bant genişliği)
- [x] APOD seçilip görseli küçük çıkarsa Gemini'ye düşmek yerine APOD'u aday dışı bırak
- [x] Caption gövdesindeki `#etiket`leri de 30 sınırına say; hashtag sayısını 8–12'ye zorla
- [x] `history.json` atomik yazılsın (geçici dosya + rename) ve okurken dizi olduğu doğrulansın
- [x] Render'da fontların gerçekten yüklendiğini `document.fonts.check` ile doğrula
- [x] "AI görseli" rozetini bilgi slaytındaki şeride de ekle
- [x] Yerel dry run `GITHUB_REPOSITORY` istemesin; aynı gün tekrar çalışmada "nothing to commit" durumunu tolere et
- [x] `package.json`'a `engines: { node: ">=24" }` ekle
- [x] Test boşlukları: `verifyCarousel` için doğrudan test, publish'te ağ/zaman aşımı hatası testi, test geçici klasörlerini temizleme
