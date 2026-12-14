# finducosmos

Her gün NASA kaynaklı, İngilizce bir uzay Reel'i (dikey video) hazırlayan GitHub Actions otomasyonu. Bot videoyu ve caption'ı hazırlar, bir issue açar; Instagram'da paylaşımı sen elle yaparsın.

- Konu ve metin: Claude · Görsel: NASA APOD / NASA Image Library (yalnızca gerçek NASA görselleri) · Video: HyperFrames (HTML'den video; FFmpeg + Chrome gerekir)
- Her bilgi NASA kaynak metniyle doğrulanır; doğrulanamazsa o gün için post hazırlanmaz.
- Hazırlanan her gün `posts/YYYY-MM-DD/` altında (`content.json`, `caption.txt`), geçmiş `history.json` içinde. Video `reels` release'ine yüklenir.

Kurulum: [SETUP.md](SETUP.md) · Tasarım: [docs/superpowers/specs](docs/superpowers/specs)

```bash
npm ci && npx hyperframes browser ensure   # FFmpeg ayrıca kurulu olmalı
npm test
DRY_RUN=true NASA_API_KEY=… npm run post   # Claude: yerelde `claude` girişin kullanılır
```
