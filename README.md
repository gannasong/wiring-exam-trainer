# Class B Indoor Wiring · Station 3 Trainer

Practice the six Station 3 transformer wiring problems with V3 diagrams, an interactive mock exam, and per-question review statistics. The Traditional Chinese interface runs from a single HTML file.

## Use offline

Double-click `index.html` to open it in your browser. No server, build, or internet connection is required. Progress and theme are stored in that browser. Keep the file at the same location to reuse local progress. If local storage is unavailable, exercises still work for the current page session.

Tap or click two terminals to add a jumper, or select a terminal and an LV bus in either order. Select the wire to remove it. The same diagram controls accept Enter or Space. After ordinary practice, compare the attempt with the V3 diagram and revise the wiring.

The timed drill shuffles all six problems and accepts one submission per problem. The summary reveals the question numbers and offers a new timed round for missed problems.

## Publish on GitHub Pages

Target URL: [Station 3 Trainer](https://gannasong.github.io/wiring-exam-trainer/).

In the repository's **Settings → Pages**, choose **Deploy from a branch**, select **main** and **/(root)**, then save. GitHub Pages serves the root `index.html` directly.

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
