# Building Lento

You need a Mac with an Apple chip, Node 22, and Rust.

1. **The app's packages:** `cd app && npm install && cd ..`
2. **The sheet music libraries:** `node tools/build-score.mjs`, then the models that read printed pages: `node tools/fetch-score-models.mjs`
3. **The engine that hears the notes.** Lento uses `neothesia-ai` from Neothesia, with a small change that prints notes as they are found:
   ```
   git clone https://github.com/PolyMeilex/Neothesia engine/neothesia
   cd engine/neothesia
   git checkout cd7f146f3804bc2744e2293438c935be84c4ab58
   git apply ../../engine-src/neothesia-live-notes.patch
   cargo build --release -p neothesia-ai
   mkdir -p ../bin && cp target/release/neothesia-ai ../bin/
   cd ../..
   ```
4. **yt-dlp:** put the official [`yt-dlp_macos`](https://github.com/yt-dlp/yt-dlp/releases) in `engine/bin/` and make it executable.
5. **The models,** in `engine/models/`:
   - `transkun.onnx`: Transkun exported to ONNX, from Neothesia's pull request 446 (SHA-256 `9bd7e5caf344091b7ed83c6e796ac9f802684bb41f5b90568fc2a6a58606807c`). `tools/split_transkun.py` splits it for the browser.
   - `htdemucs_6s.onnx`: from [Hugging Face](https://huggingface.co/gutowskid777/piano-transcription-onnx), or export it with `tools/export_demucs_core.py`.
6. **Run it:** `cd app && npm start`. **Package it:** `npm run dist -- --dir`, which writes `dist/mac-arm64/Lento.app`.

The website is `node web/build.mjs --live --try`, then `node web/dev/serve.mjs web/live 8852`. It needs `web/src/demo/clair-de-lune.m4a` and the three `web/cover/*-rest.mp4` films, which are too big for this repository; `web/cover/dev/film.cjs` makes the films from the app.
