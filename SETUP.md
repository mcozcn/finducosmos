# Kurulum

Bu rehber bir kez yapılır. Sıra önemlidir.

**İki paylaşım modu var** (repo değişkeni `PUBLISH_MODE`):
- `manual` (varsayılan): Bot her gün kartları ve caption'ı hazırlar, repoda bir **issue** açar; sen telefondan kaydedip paylaşırsın. Instagram API'si, §2 ve §3 **gerekmez**. GitHub bildirimlerini açık tut (mobil uygulama ya da e-posta).
- `instagram`: Bot kendisi paylaşır. §2 ve §3 gerekir; `PUBLISH_MODE=instagram` değişkenini ekle.

## 1. Anahtarları al

| Secret | Nereden |
|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | Kendi terminalinde `claude setup-token` (aşağıya bak) |
| `NASA_API_KEY` | api.nasa.gov → Generate API Key (ücretsiz) |

**Claude aboneliği ile (API anahtarı yok):** Claude çağrıları Claude Code CLI (`claude -p`) üzerinden yapılır ve abonelikten (Pro/Max) düşer.
`claude setup-token` tarayıcıda giriş yaptırır ve 1 yıl geçerli bir token yazdırır; hiçbir yere kaydetmez, kopyala.
Token dolmadan yenile (takvime not al). Repoya ayrıca `ANTHROPIC_API_KEY` ekleme: ikisi birden varsa CLI API anahtarını kullanır.

## 2. Instagram API (Instagram Login) — yalnızca `instagram` modu

1. Hesabın Creator veya Business olmalı (Ayarlar → Hesap türü).
2. developers.facebook.com → **Uygulama oluştur** → kullanım: "Diğer" → tür: **Business**.
3. Uygulamaya **Instagram** ürününü ekle → "API setup with Instagram login".
4. İzinleri (permissions) ekle: `instagram_business_basic`, `instagram_business_content_publish`.
5. "Generate access tokens" bölümünde Instagram hesabını ekle ve **token oluştur**. Bu kısa ömürlü değil, 60 günlük uzun ömürlü token'dır; kopyala.
6. IG kullanıcı ID'ni al:
   ```bash
   curl "https://graph.instagram.com/v23.0/me?fields=user_id,username&access_token=TOKEN"
   ```
   Dönen `user_id` → `IG_USER_ID`. Token → `IG_ACCESS_TOKEN`.
7. Uygulama "Development" modunda kalabilir; kendi hesabına paylaşım için yeterlidir.

## 3. Token yenileme için PAT — yalnızca `instagram` modu

github.com/settings/personal-access-tokens → **Fine-grained token** → yalnızca `finducosmos` reposu → Repository permissions → **Secrets: Read and write**. Süreyi 1 yıl seç; dolmadan yenile. → `GH_PAT`.

## 4. Secret'ları ekle

Repo → Settings → Secrets and variables → Actions → **New repository secret**: `CLAUDE_CODE_OAUTH_TOKEN`, `NASA_API_KEY` (ve `instagram` modunda ayrıca `IG_USER_ID`, `IG_ACCESS_TOKEN`, `GH_PAT`).

Ya da terminalden, her biri değeri gizli sorar:
```
gh secret set CLAUDE_CODE_OAUTH_TOKEN -R mcozcn/finducosmos
```

## 5. Deneme (paylaşmaz)

Actions → **daily-post** → Run workflow → `dry_run` işaretli → çalıştır. Bitince **Artifacts** altındaki `carousel-…` zip'ini indir, kartlara bak.

Her çalıştırma `posts/<tarih>/reel.mp4` dosyasını da üretir; canlı manuel çalıştırmada bu dosya `reels` release'ine yüklenir ve issue'da linklenir.

## 6. Repoyu public yap

Instagram görselleri herkese açık URL'den çeker. Settings → General → Danger Zone → Change visibility → Public. (Secret'lar görünmez.)

## 7. İlk gerçek paylaşım

Actions → daily-post → Run workflow → `dry_run` **işaretsiz**. Instagram'da gönderiyi kontrol et.

## 8. Günlük otomasyonu aç

Settings → Secrets and variables → Actions → **Variables** → `ENABLE_SCHEDULE` = `true`. Artık her gün 16:07'de paylaşımı hazırlar; GitHub geciktirirse 18:07 ve 20:07'de tekrar dener (hazırlanmış günü atlar). Kapatmak için `false` yap.

## Sorun giderme

- Workflow kırmızıysa GitHub e-posta atar; çoğunlukla o gün paylaşım yapılmamıştır. İSTİSNA: logda "Publish outcome unknown" ya da history `::error::` notu varsa gönderi yayında olabilir; tekrar çalıştırmadan önce Instagram'ı kontrol et. Logda hangi adımın düştüğü yazar.
- "failed fact verification" → içerik kaynakla uyuşmadı; bilerek paylaşılmadı. Elle tekrar çalıştırabilirsin.
- "Claude failed … Failed to authenticate" → `CLAUDE_CODE_OAUTH_TOKEN` süresi dolmuş ya da yanlış; `claude setup-token` ile yenisini al ve secret'ı güncelle.
- refresh-ig-token auth hatası → `GH_PAT` süresi dolmuş olabilir, 3. adımı tekrarla.
- `main` dalında branch protection/ruleset varsa github-actions'ın push etmesine izin ver; yoksa bot commit'i düşer.
- Token hatası → Actions → refresh-ig-token → Run workflow. O da düşerse 2. adımı tekrarla.
- Çalıştırma, tarih, `mediaId`, permalink ve history girdisi JSON'unu içeren bir `::error::` notuyla kırmızı bittiyse gönderi Instagram'da YAYINDADIR; yalnızca `history.json` push'u başarısız olmuştur. O JSON girdisini `history.json` dosyasına elle ekleyip commit et; yoksa bir sonraki çalıştırma aynı günü tekrar paylaşabilir.
