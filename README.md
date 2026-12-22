# 室內配線乙級｜第三站變壓器結線練習

直接用瀏覽器開啟 `index.html`。練習頁面可離線使用，進度和主題設定保存在目前瀏覽器。建議固定從同一個檔案位置開啟。若瀏覽器拒絕本機儲存，當次頁面仍可作答。

- **看題推線圖解**包含六題 V3 標準圖、推線順序、電壓與重大缺點。
- **動手接線模擬考**可盲抽、指定、按弱題抽考或依題號練習。先選列再選端子以接低壓線，或依次選兩個端子跨接。重選同一條線可拆除。判分後可並列標準圖並修改作答。
- **持續複習與熟練度**保存各題作答、正確率、連續通過、用時和常錯項目。清除前會確認。

端子等效依題型判定，須先符合跨接拓撲。避雷器接左側獨立地棒。外殼與低壓被接地線各用獨立支線直達右側共用地棒，外殼經低壓線接地會判錯。

## Verification

Run the domain fixtures with Node.js.

```sh
node --test tests/grading.test.mjs
```

The browser check uses Chromium and iPhone-emulated WebKit in isolated offline contexts. Install Playwright and its engines into a temporary directory outside the checkout, then run the test from the checkout.

```sh
trainer_tmp=$(mktemp -d)
npm install --prefix "$trainer_tmp" playwright
PLAYWRIGHT_BROWSERS_PATH="$trainer_tmp/browsers" "$trainer_tmp/node_modules/.bin/playwright" install chromium webkit
PLAYWRIGHT_BROWSERS_PATH="$trainer_tmp/browsers" \
  TRAINER_PLAYWRIGHT="$trainer_tmp/node_modules/playwright/index.mjs" \
  TRAINER_SHOTS="$trainer_tmp" node tests/browser.mjs
```
