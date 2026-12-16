# Yılan 3D (Arcade+)

Three.js (WebGL) ile geliştirilmiş, derleme adımı gerektirmeyen, 60 FPS akıcı animasyonlu, 3 temalı Türkçe 3D Yılan oyunu.

- **Canlı Demo (GitHub Pages):** https://arstaha.github.io/oyun-2/

## Özellikler
- **Gerçek 3D WebGL Sahne (Three.js):** Dinamik gölgeler, `UnrealBloomPass` ışık parlaması, 3D parçacık patlamaları ve kamera sarsıntısı.
- **60+ FPS Akıcı İnterpolasyon:** Klasik `20x20` ızgara hassasiyeti korunurken yılanın başı ve gövdesi kareler arasında pürüzsüz kayar.
- **3 Seçilebilir 3D Tema:** *Neon Siber*, *Stüdyo* ve *Doğa* (çevre dekorları, ışıklandırma, yem modelleri ve arayüz renkleri anlık değişir).
- **Arcade+ Mekanikleri:** Süreli **Altın Bonus Yem (`+30×`)**, **Kombo Çarpanı (`x1–x5`)**, kademeli hızlanma & seviye sistemi, **Duvarlı / Geçişli** duvar modu, **Rahat / Klasik / Usta** zorlukları ve kalıcı **Rekor (`localStorage`)**.
- **3 Kamera Açısı (`C`):** *İzometrik*, *Takip* ve *Üstten 3D* arasında akıcı geçiş.
- **Prosedürel Ses Motoru (Web Audio API):** Harici ses dosyası olmadan dinamik tempolu vintage 8-bit arka plan müziği ve yem, bonus, seviye atlama, kaybetme ses efektleri.
- **Mobil Destek:** Dokunmatik kaydırma (swipe) ve ekran üstü yön tuşları (D-Pad).

## Kontroller
| Tuş | İşlev |
| --- | --- |
| `Ok Tuşları` / `W A S D` | Yönlendir / Oyunu Başlat |
| `Boşluk` | Başlat / Devam Et / Yeniden Başlat |
| `C` | Kamera açısını değiştir |
| `P` / `Esc` | Duraklat / Devam Et |
| `M` | Müziği aç / kapat |
