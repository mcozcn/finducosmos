# Yapılacaklar

Bot İngilizce ve yalnızca Reel üretir: her gün bir issue açar, videoyu Instagram'da sen paylaşırsın. Akış: [SETUP.md](SETUP.md) · Tasarım: [docs/superpowers](docs/superpowers)

## Canlıya geçiş

- [x] `CLAUDE_CODE_OAUTH_TOKEN` ve `NASA_API_KEY` secret'ları ekli
- [x] Repo değişkeni `ENABLE_SCHEDULE=true` → her gün 06:07 / 08:07 / 10:07 / 12:07'de (İstanbul) günün 2 Reel'i hazırlanır (`<tarih>` ve `<tarih>-2`)
- [ ] İngilizce Reel akışını `dry_run` ile dene; videoya ve caption'a bak (`exclude_topics` ile birkaç örnek üretilebilir)
- [ ] İlk canlı günde issue'daki videoyu indir, Instagram'da Reel olarak paylaş, issue'yu kapat
- [ ] Kullanılmayan `IG_USER_ID`, `IG_ACCESS_TOKEN`, `GH_PAT` secret'larını sil (ve varsa `PUBLISH_MODE` değişkenini)
