# Bilingual Text Generator

![License](https://img.shields.io/badge/license-CC%20BY--NC%204.0-blue.svg)
![Status](https://img.shields.io/badge/status-active-success.svg)
![Theme](https://img.shields.io/badge/theme-light%20%2F%20dark-blueviolet)

A browser app for combining English and French speaking notes and rehearsing a script in a teleprompter. Script text and saved sessions stay in the browser.

## Key Features

- **Speech Mode**: Automatically balances content based on time blocks.
  - **Smart Calculation**: "Optimal" mode calculates the best switch interval to keep languages balanced.
  - **Manual Control**: Set a target time for language blocks. The app switches at paragraph boundaries.
- **Presentation Mode**: Aligns slides for bilingual decks.
  - **Single Language**: Uses one language per slide and balances the complete script.
  - **Mixed Mode**: Splits each slide into English and French sections.
  - **Pattern Control**: Choose between Alternating (A-B, B-A) or Repeating (A-B, A-B) patterns.
- **Interactive Features**:
  - **Save & Load**: Local storage support to save your work. Create multiple named sessions and reload them anytime.
  - **Live Teleprompter**: Rehearse a bilingual result or paste your own script. Follow the highlighted words, move between sentences, and adjust your reading speed.
- **Robust Tools**:
  - **Formatting Helper**: Auto-formats raw text to add slide headers or clean up spacing.
  - **Live Statistics**: Real-time word counts and duration estimates based on WPM.
  - **Validation**: Smart checks for missing content or slide mismatches.
- **Modern UI**:
  - **Dark Mode**: Fully supported with system preference detection and manual toggle.
  - **Responsive**: Works brilliantly on desktops, tablets, and mobile devices.
  - **Bilingual Interface**: Toggle the entire app UI between English and French instantly.
- **Privacy First**: Runs entirely in your browser. No text is sent to any server.

## Usage

1. Open the [GitHub Pages app](https://ampercival.github.io/text-bilingual/). Choose **Speech** or **Presentation**, then paste both versions or load an example.
2. Choose the starting language, speaking pace, and the settings for that mode. Select **Generate Bilingual Text** to preview the script.
3. Select **Review alignment** and check the English and French pairs. Move or join passages where needed, and choose which language to speak for individual passages or slides. Select **Both languages** for key messages you want both audiences to hear.
4. Apply the review, then copy or download the result or select **Live Mode**. Expand **Planned language blocks** to see where the script switches and how long each block is expected to take.

When an example, reset, or saved session replaces unsaved edits, use **Restore draft** to recover them. The app keeps one recovery draft in the current browser.

Use **Save Session** for named, browser-local work. Turn on **Keep drafts on this device** to restore the bilingual and standalone editors after a reload. **Save project file** exports both editors, alignment choices, and rehearsal settings as JSON, and **Open project** restores them on another device. Turning off autosave removes the automatic copy. Named sessions and the recovery draft have their own controls.

To rehearse a script you already wrote, use **Open Teleprompter** at the top of the page, paste the script, and select **Open Live Mode**. Use **Edit script** to return to your draft.

### Speaking pace

For public speaking, try 120 WPM for technical material or listeners new to the topic or language, 135 WPM for a general talk, or 150 WPM for familiar material and lively delivery. These are rehearsal starting points. Vary your pace and leave pauses around key points. [Toastmasters International](https://www.toastmasters.org/magazine/magazine-issues/2021/sept/quit-talking-quickly) · [University of Kansas public-speaking textbook](https://opentext.ku.edu/publicspeakingperformance/chapter/speaking-occasion/) · [University of Minnesota vocal delivery guide](https://open.lib.umn.edu/commpractice/chapter/vocal-delivery/)

Choose a suggested speed beside the Live Mode slider, or use **Find my pace** to time yourself reading a short excerpt from your script. The browser measures elapsed time between the two button presses and recommends a speed in words per minute. It does not use a microphone.

The selected WPM controls the reading estimate in the editor and Live Mode. Try word-by-word, syllable-weighted, or whole-phrase pacing at the same WPM. Punctuation redistributes time within that pace. An explicit cue such as `[pause 2s]` adds two seconds to the plan. Generated scripts use the source language of each passage. For pasted scripts, choose auto-detection, English, or French. Syllable estimates can vary for names, numbers, and optional sounds such as the French schwa. [Crystal and House on syllable duration](https://pubmed.ncbi.nlm.nih.gov/2380438/) · [Syllable variation in spontaneous French](https://doi.org/10.1016/j.specom.2005.03.006)

Use **Rehearsal plan** to set an overall or per-section time target and compare the estimate with actual rehearsal time. In **Manual rehearsal**, start the clock and advance with Next sentence or the right arrow. The report records elapsed time, pauses, and backtracks. When you reset or change pacing, it keeps recent runs for the same script in the current tab so you can compare them.

**Voice follow (beta)** uses optional on-device speech recognition on compatible browsers. The app checks for the English and French packs it needs, then uses the microphone when you press Play. Use Previous and Next to correct position when recognition loses its place. [On-device speech recognition design](https://github.com/WebAudio/web-speech-api/blob/main/explainers/on-device-speech-recognition.md)

### Input Formatting Guide

-   **Speech Mode**: Use at least two matching paragraphs per language. Separate paragraphs with a blank line and keep the same number and order in both languages.
-   **Presentation Mode**:
    ```text
    # Slide 1 Title
    Content for slide 1...

    # Slide 2 Title
    Content for slide 2...
    ```
    *Use the "Format Text" button to automatically add these headers if specific keywords like "Slide" or "Diapositive" are detected!*

## Project Structure

-   `index.html`: The main application structure.
-   `style.css`: All styling, including the expansive Dark Mode theme variables and responsive layout.
-   `script.js`: Form workflow, validation, output, and UI wiring.
-   `merger.js`: Speech and presentation parsing, merging, and estimates.
-   `practice.js`: Live Mode, playback timing, and the pace exercise.
-   `alignment.js`: Pair review, reordering and grouping, delivery choices, and numeric anchors.
-   `merge-worker.js`: Runs mixed-slide optimization for large presentations off the browser’s UI thread.
-   `sessions.js` and `translations.js`: Browser session storage and English/French interface copy.
-   `examples/`: Sample text files for testing.

## Development

This project is built with **Vanilla HTML, CSS, and JavaScript**. No build tools, bundlers, or frameworks are required.

Run `python -m http.server 8000 --bind 127.0.0.1` from the project root and open `http://127.0.0.1:8000/`. Serving over HTTP lets the example buttons fetch their text files. Run the core regression tests with `node --test tests/core.test.cjs`.

## License

Content is licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
You are free to use and adapt this tool for non-commercial purposes with credit.
