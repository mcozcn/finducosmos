# Kurulum

Bu rehber bir kez yapılır. Sıra önemlidir.

Bot her gün bir Reel ve caption hazırlar, repoda bir **issue** açar; sen videoyu indirip Instagram'da paylaşırsın. Instagram API'si gerekmez. GitHub bildirimlerini açık tut (mobil uygulama ya da e-posta).

> `IG_USER_ID`, `IG_ACCESS_TOKEN` ve `GH_PAT` secret'ları artık kullanılmıyor; repo sahibi bunları silebilir.

## 1. Anahtarları al

| Secret | Nereden |
|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | Kendi terminalinde `claude setup-token` (aşağıya bak) |
| `NASA_API_KEY` | api.nasa.gov → Generate API Key (ücretsiz) |

**Claude aboneliği ile (API anahtarı yok):** Claude çağrıları Claude Code CLI (`claude -p`) üzerinden yapılır ve abonelikten (Pro/Max) düşer.
`claude setup-token` tarayıcıda giriş yaptırır ve 1 yıl geçerli bir token yazdırır; hiçbir yere kaydetmez, kopyala.
Token dolmadan yenile (takvime not al). Repoya ayrıca `ANTHROPIC_API_KEY` ekleme: ikisi birden varsa CLI API anahtarını kullanır.

## 2. Secret'ları ekle

Repo → Settings → Secrets and variables → Actions → **New repository secret**: `CLAUDE_CODE_OAUTH_TOKEN`, `NASA_API_KEY`.

Ya da terminalden, her biri değeri gizli sorar:
```
gh secret set CLAUDE_CODE_OAUTH_TOKEN -R mcozcn/finducosmos
```

## 3. Deneme (issue açmaz, yüklemez)

Actions → **daily-post** → Run workflow → `dry_run` işaretli → çalıştır. Bitince **Artifacts** altındaki `reel-…` zip'ini indir; `posts/<tarih>/reel.mp4` videosuna ve `caption.txt`'ye bak.

Aynı günde birkaç örnek Reel üretmek için `exclude_topics` alanına kaçınılacak konu başlıklarını `|` ile ayırarak yaz (yalnızca dry run için).

## 4. İlk gerçek çalıştırma

Actions → daily-post → Run workflow → `dry_run` **işaretsiz**. Video `reels` release'ine yüklenir, bir issue açılır. Issue'daki videoyu ve caption'ı kontrol et, aşağıdaki akışla paylaş.

## 5. Günlük otomasyonu aç

Settings → Secrets and variables → Actions → **Variables** → `ENABLE_SCHEDULE` = `true`. Artık her gün 2 Reel hazırlanır: 06:07 (İstanbul) çalışması ilkini (`<tarih>`), 08:07 çalışması ikincisini (`<tarih>-2`) yapar; 10:07 ve 12:07 başarısız olanı tekrar dener (cron `7 3,5,7,9 * * *`; ikisi de hazırsa günü atlar). Kapatmak için `false` yap.

## Günlük akış: issue'dan paylaşma

1. Açılan issue'daki videoyu telefona indir.
2. Instagram'da **Reel** olarak yükle.
3. Issue'daki caption'ı kopyalayıp yapıştır.
4. Paylaşınca issue'yu kapat.

Issue'nun üstündeki otomatik görsel kontrol notlarına (varsa) paylaşmadan önce bak.

## Aynı günü yeniden üretme

Actions → daily-post → Run workflow → `redo_date` = `YYYY-MM-DD`: o günün metni aynı kalır, görseller yeniden seçilir, Reel yeniden render edilir ve günün issue'su güncellenir.

## Sorun giderme

- Workflow kırmızıysa GitHub e-posta atar; çoğunlukla o gün için Reel hazırlanmamıştır. Logda hangi adımın düştüğü yazar. FFmpeg ya da Chrome adımı düşerse Reel üretilemez (zorunlu adımlardır).
- "failed fact verification" → içerik kaynakla uyuşmadı; bilerek hazırlanmadı. Elle tekrar çalıştırabilirsin.
- "Claude failed … Failed to authenticate" → `CLAUDE_CODE_OAUTH_TOKEN` süresi dolmuş ya da yanlış; `claude setup-token` ile yenisini al ve secret'ı güncelle.
- `main` dalında branch protection/ruleset varsa github-actions'ın push etmesine izin ver; yoksa bot commit'i düşer.
- Logda `::error::Opened … but history push failed` notu varsa issue açılmıştır ama `history.json` güncellenmemiştir; notta yazan JSON girdisini `history.json` dosyasına elle ekleyip commit et, yoksa bir sonraki çalıştırma aynı günü tekrar hazırlayabilir.
