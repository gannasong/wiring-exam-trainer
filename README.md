# Class B Indoor Wiring · Station 3 Trainer

Practice the six Station 3 transformer wiring problems with school wiring diagrams, an interactive mock exam, and per-question review statistics. The Traditional Chinese interface runs from a single HTML file.

## Use offline

Double-click `index.html` to open it in your browser. No server, build, or internet connection is required. Progress and theme are stored in that browser. Keep the file at the same location to reuse local progress. If local storage is unavailable, exercises still work for the current page session.

Learn, Practice, and answer comparison use the same vector pole. Learn can show all wiring or isolate high voltage, secondary interconnects, LV leads, and grounding. The dashed primary delta routes on questions 3 and 6 are preset. Every transformer also starts with its dotted X3–X2 bridge installed. Both pins remain available for student wiring, and the grader treats the bridge as part of the equipment. Gaps and crossover humps mark wires that pass without joining.

Learn shows the verified school cut lengths in centimetres by default. The length toggle also appears with the school reference after submitting ordinary practice. The school diagrams use straight yellow LV drops and a C-shared V primary in questions 1 and 2. The grader also accepts the complete B-shared V3 primary with its explicit bushing jumper and electrically equivalent secondary connections.

Select two terminals to add a wire. When a terminal is selected, red dashed rings mark its editable connections. Select a ringed terminal to remove that one wire. Both endpoints accept Enter or Space. On a narrow screen, use the region buttons to enlarge the pole, then scroll within the diagram. A selected terminal stays active while you scroll or change the zoom.

Select a wire and press its floating × to remove it. Select the empty canvas or press Escape to dismiss the confirmation. The wire list also provides a direct delete button. The sticky Undo button, Cmd+Z, and Ctrl+Z reverse the last wiring edit, including a batch clear. Fixed connections and high-voltage prefill are protected while active.

Practice starts in full-wiring scope. Add a rose COS-to-LA jumper between the upper terminals of each equipped phase, including on the delta questions. The high-voltage prefill switch supplies the school's primary wiring, HV taps, and those jumpers. Connect the arresters to the upper right independent rod and run separate tank and LV ground branches to the lower left common rod. Switching scopes keeps your own wiring. After a failed practice submission, Clear Wrong Wires is available when the grader identifies specific mistakes. It removes those wires in one undoable step and leaves ambiguous connections for manual review. You can also compare the attempt with the school reference and revise the wiring.

The timed drill shuffles all six problems and accepts one submission per problem. The summary reveals the question numbers and offers a new timed round for missed problems.

## Publish on GitHub Pages

Target URL: [Station 3 Trainer](https://gannasong.github.io/wiring-exam-trainer/).

In the repository's **Settings → Pages**, choose **Deploy from a branch**, select **main** and **/(root)**, then save. GitHub Pages serves the root `index.html` directly.

## Verification

Run the grading fixtures and finite-domain checks with Node.js.

```sh
node --test
```

The browser check uses Chromium and iPhone-emulated WebKit in fresh isolated contexts with external requests blocked and offline mode during practice. Install Playwright and its engines into a temporary directory outside the checkout, then run the test from the checkout.

```sh
trainer_tmp=$(mktemp -d)
npm install --prefix "$trainer_tmp" playwright
PLAYWRIGHT_BROWSERS_PATH="$trainer_tmp/browsers" "$trainer_tmp/node_modules/.bin/playwright" install chromium webkit
PLAYWRIGHT_BROWSERS_PATH="$trainer_tmp/browsers" \
  TRAINER_PLAYWRIGHT="$trainer_tmp/node_modules/playwright/index.mjs" \
  TRAINER_SHOTS="$trainer_tmp" node tests/browser.mjs
```

Run the seeded wiring journeys against the same browsers.

```sh
PLAYWRIGHT_BROWSERS_PATH="$trainer_tmp/browsers" \
  TRAINER_PLAYWRIGHT="$trainer_tmp/node_modules/playwright/index.mjs" \
  node tests/browser-properties.mjs
```

Both browser suites accept `TRAINER_TARGET` as the path of an offline HTML file or the exact HTTPS URL of the document. For HTTPS, the suites permit navigation to that document and block other HTTP requests.

To compare startup, grading and SVG rerender timings with the pre-hardening version, use the same browser binaries and the same 294-case grading fixture on both sides.

```sh
git show 3bd1eec:index.html > "$trainer_tmp/base.html"
git show 3bd1eec:tests/grading.test.mjs > "$trainer_tmp/grading.test.mjs"
PLAYWRIGHT_BROWSERS_PATH="$trainer_tmp/browsers" \
  TRAINER_PLAYWRIGHT="$trainer_tmp/node_modules/playwright/index.mjs" \
  node tests/benchmark.mjs "$trainer_tmp/base.html" index.html "$trainer_tmp/grading.test.mjs"
```
