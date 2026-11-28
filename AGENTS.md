# Bilingual Text Generator

## Project map

- This is a static browser app that combines supplied English and French text into one speech or set of presentation notes. It uses plain HTML, CSS, and JavaScript with no build step or package dependencies. Keep user text and saved sessions in the browser.
- `index.html` is the entry point. Keep its IDs, radio group names, and values in sync with the DOM lookups and event handlers in `script.js`.
- `script.js` wires the interface. `merger.js` contains speech and presentation logic, `practice.js` handles teleprompter playback and pace calibration, `sessions.js` handles named saves, and `translations.js` contains English and French interface copy. Keep the deferred script order in `index.html`.
- `alignment.js` owns the pair review and delivery choices. Large mixed decks use `merge-worker.js`. Preview and Live Mode use the timing functions in `practice.js`.
- `style.css` is the active stylesheet. Use its theme variables and existing responsive styles. `style.css_snippet` is an unlinked reference snippet.
- `examples/` contains paired English and French fixtures for both modes. Use `README.md` for the user workflow and check the implementation before treating a `TODO.md` entry as current.

## Changes that affect multiple features

- Update both `en` and `fr` entries in `translations` when changing visible copy, validation, tooltips, or accessible labels. Wire them through `applyTranslations()` or the relevant event handler. Check dynamic messages and modal text as well as the main form.
- Preserve English and French fixture alignment. Speech pairs paragraphs separated by blank lines. Presentation pairs `#` slide headings in order, then pairs paragraphs within each slide. When changing generation, check both starting languages, speech's optimal and manual intervals, and presentation's single and mixed layouts, including both mixed patterns.
- The generated text feeds the preview, clipboard, Markdown download, and Live Mode. When changing headings, separators, tokenization, or punctuation timing, review those consumers together. Render pasted text and session names as literal text wherever they are displayed.
- Preserve compatibility with existing `localStorage` data. Named sessions use `text_bilingual_sessions` and store input text and form options. When changing a persisted setting, check both saving and restoring and handle older sessions with missing fields.

## Verification

- Run `node --test tests/core.test.cjs` for the merger and pacing regressions. Use `node --check` on changed JavaScript files.
- From the repository root, run `python -m http.server 8000 --bind 127.0.0.1`, then open `http://127.0.0.1:8000/` in a browser. Use HTTP for the example buttons, which load fixture files with `fetch()`.
- Use the bundled examples to generate output in both modes. For generation changes, check language order, alignment errors, preview, and copy or download. For Live Mode changes, check generated and directly pasted text, timing calibration, play, pause, reset, sentence navigation, countdown, and pause on slide headings. For session changes, save, reload the page, and load the session.
- For interface changes, check both UI languages, light and dark themes, and a narrow viewport. Check keyboard operation when changing controls or dialogs.
