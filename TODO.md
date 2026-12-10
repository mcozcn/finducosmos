# Yapılacaklar

Kod `main`'de hazır (107/107 test). Mod: `manual` — bot her gün bir issue açar, paylaşımı sen yaparsın. Aşağıdakiler canlıya geçiş ve sonraki iyileştirmeler.
Ayrıntılı adımlar: [SETUP.md](SETUP.md) · Plan: [docs/superpowers/plans](docs/superpowers/plans/2026-11-20-daily-space-carousel.md)

## 1. Canlıya geçiş (sırayla)

- [x] Anahtarları al ve ekle: `CLAUDE_CODE_OAUTH_TOKEN`, `NASA_API_KEY` (SETUP.md §1, §4) — Gemini kaldırıldı, yalnızca NASA görselleri
- [ ] (Yalnızca `instagram` modu) Meta uygulaması, `IG_USER_ID`, `IG_ACCESS_TOKEN`, `GH_PAT` → aşağıdaki §3
- [x] `daily-post` workflow'unu `dry_run` işaretli çalıştır; artifact'taki kartlara ve `content.json`'a bak
- [x] Dry run'da şunları doğrula:
  - [x] Claude çağrısı (`claude -p`, abonelik token'ı) CI'da çalışıyor (2026-12-04)
  - [x] Kartlarda Türkçe karakterler ve fontlar CI'da da doğru
- [x] Repoyu public yap (Instagram görselleri herkese açık URL'den çeker)
- [x] `dry_run` işaretsiz ilk çalıştırmayı elle tetikle; açılan issue'daki kartları ve caption'ı kontrol et, Instagram'da paylaş
- [x] Repo değişkeni `ENABLE_SCHEDULE=true` (2026-12-04) → her gün 16:00 civarında yeni issue açılır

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

## 3. Doğrudan paylaşım (`instagram` modu)

Bot şu an `manual` modda: kartları hazırlar, issue açar, paylaşımı sen yaparsın. `instagram` modunda bot Instagram'ın resmi API'siyle kendisi paylaşır. Kod hazır; yalnızca Meta tarafı kurulmalı (bir kerelik, ~20–30 dk). Ayrıntı: [SETUP.md](SETUP.md) §2–3.

- [ ] Instagram hesabını profesyonel yap: Ayarlar → Hesap türü → **Creator** veya **Business** (ücretsiz)
- [ ] developers.facebook.com → **Uygulama oluştur** → kullanım "Diğer" → tür **Business**
- [ ] Uygulamaya **Instagram** ürününü ekle → "API setup with Instagram login"
- [ ] İzinleri ekle: `instagram_business_basic`, `instagram_business_content_publish`
- [ ] "Generate access tokens" → hesabı ekle → 60 günlük token'ı kopyala (→ `IG_ACCESS_TOKEN`)
- [ ] Kullanıcı ID'sini al (dönen `user_id` → `IG_USER_ID`):
  ```bash
  curl "https://graph.instagram.com/v23.0/me?fields=user_id,username&access_token=TOKEN"
  ```
- [ ] Token yenileme için fine-grained PAT: github.com/settings/personal-access-tokens → yalnızca `finducosmos` → **Secrets: Read and write**, 1 yıl (→ `GH_PAT`)
- [ ] Secret'ları ekle (her komut değeri gizli sorar):
  ```bash
  gh secret set IG_USER_ID -R mcozcn/finducosmos
  gh secret set IG_ACCESS_TOKEN -R mcozcn/finducosmos
  gh secret set GH_PAT -R mcozcn/finducosmos
  ```
- [ ] Actions → **refresh-ig-token** → Run workflow; yeşil bittiğini gör
- [ ] Modu aç:
  ```bash
  gh variable set PUBLISH_MODE -b instagram -R mcozcn/finducosmos
  ```
- [ ] İlk otomatik paylaşımı Instagram'da kontrol et

Notlar:
- Uygulama "Development" modunda kalabilir; kendi hesabına paylaşım için Meta onayı gerekmez.
- Geri dönmek için `PUBLISH_MODE` = `manual`.
- Bu modda paylaşımdan önce insan kontrolü yok (doğruluk kontrolü ve kart incelemesi yine çalışır). Yeni slayt metinleri birkaç gün issue'larda iyi görünene kadar `manual`'da kalmak daha güvenli.
- Tarayıcı otomasyonu ya da şifreyle giriş yapan araçlar kullanılmaz: Instagram şartlarına aykırı, hesap kısıtlanabilir. Resmi API tek güvenli yol.

## 4. Reel

- [x] Günlük Reel: bot her gün dikey bir video üretir, `reels` release'ine yükler ve issue'ya linkler (2026-12-10)
- [ ] İlk canlı günde Reel linkini telefondan aç, indir ve Instagram'da Reel olarak paylaş
- [ ] (Sonra) instagram modunda Reel'i otomatik paylaş
