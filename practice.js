const englishSyllableExceptions = new Map([
    ['audio', 3], ['being', 2], ['business', 2], ['create', 2], ['created', 3],
    ['doing', 2], ['every', 2], ['fire', 1], ['going', 2], ['hour', 1],
    ['people', 2], ['quiet', 2], ['queue', 1], ['science', 2], ['video', 3]
]);
const frenchSyllableExceptions = new Map([
    ['aient', 1], ['aiment', 1], ['changent', 1], ['évidemment', 4],
    ['parlent', 1], ['pensent', 1], ['prennent', 1], ['restent', 1],
    ['réunion', 3], ['soient', 1], ['travaillent', 2]
]);
const englishClues = new Set('the and with this that these those from they their your have would could should will which what when where there our we are is was you read reads begins now'.split(' '));
const frenchClues = new Set('les des une dans pour avec aux est sont nous vous ils elles pas très cette ces notre votre leur leurs qui que quoi dont donc plus bonjour merci'.split(' '));
const practicePaces = { careful: 120, general: 135, brisk: 150 };

function syllableEstimate(word, lang) {
    // Estimate spoken vowel groups after accounting for common silent endings.
    let count = 0;
    for (const part of word.normalize('NFC').toLowerCase().split(/['’\-]/)) {
        if (lang === 'fr') {
            const known = frenchSyllableExceptions.get(part);
            const vowels = /[aeiouyàâéèêëîïôùûüÿœæ]+/g;
            const spoken = part.replace(/aient$/, 'ai').replace(/(?:es?)$/, '');
            const groups = spoken.match(vowels) ?? part.match(vowels) ?? [];
            count += known ?? groups.length;
        } else {
            const known = englishSyllableExceptions.get(part);
            let spoken = part.replace(/qu/g, 'q');
            if (!/[td]ed$/.test(spoken)) spoken = spoken.replace(/ed$/, 'd');
            if (!/(?:[scgxz]|ch|sh)es$/.test(spoken)) spoken = spoken.replace(/es$/, 's');
            if (!/[^aeiouy]le$/.test(spoken)) spoken = spoken.replace(/e$/, '');
            const groups = spoken.replace(/^y/, '').match(/[aeiouy]+/g);
            count += known ?? (groups?.length || (/[aeiouy]/.test(part) ? 1 : 0));
        }
    }
    return count;
}

function readingWeight(token, lang = 'en') {
    const words = readingWords(token);
    const weight = words.reduce((total, word) => {
        const syllables = /^[\p{Script=Latin}\p{M}'’-]+$/u.test(word) ? syllableEstimate(word, lang) : 0;
        return total + (syllables
            ? 0.55 + 0.45 * Math.min(6, syllables)
            : Math.min(1.7, 0.72 + Array.from(word).length * 0.065));
    }, 0);
    return (weight || 0.25) + (/[,;:—][”»"']?$/.test(token) ? 0.4 : 0);
}

function guessScriptLanguage(text) {
    let score = 0;
    for (const token of readingWords(text)) {
        const word = token.normalize('NFC').toLowerCase();
        if (frenchClues.has(word) || /^(?:[cdjlmnst]|qu)['’]|[àâçéèêëîïôœùûüÿ]/.test(word)) score += 2;
        if (englishClues.has(word)) score -= 2;
    }
    if (score) return score > 0 ? 'fr' : 'en';
    return null;
}

const pauseCuePattern = /\[(pause\s+\d+(?:[.,]\d+)?\s*s)\]/giu;

function pauseCueSeconds(text) {
    const match = /^\[pause\s+(\d+(?:[.,]\d+)?)\s*s\]$/iu.exec(text);
    return match ? Math.min(300, Number(match[1].replace(',', '.'))) : null;
}

function practiceSentences(text, generated) {
    return text
        .split(/\r\n?|\n/)
        .filter(line => !generated || !/^\s*(?:\*{3,}|-{3,})\s*$/.test(line))
        .flatMap(line => line.split(pauseCuePattern).flatMap((part, index) => {
            if (index % 2) return [`[${part}]`];
            if (/^\s*#/.test(part)) return [part];
            const pieces = part.match(/.*?[.!?]+(?:[ \t\u00a0\u202f]*[»”]|["'])?(?=\s|$)|.+$/g) ?? [];
            const sentences = [];
            for (const piece of pieces) {
                const previous = sentences.at(-1);
                if (previous && (/\b(?:dr|mr|mrs|ms|prof|st|m|mme|mlle|p)\.$/iu.test(previous) ||
                    /\bp\.\s+ex\.$/iu.test(previous) || /(?:^|[\s.])\p{Lu}\.$/u.test(previous))) {
                    sentences[sentences.length - 1] += ' ' + piece.trimStart();
                } else {
                    sentences.push(piece.trim());
                }
            }
            return sentences;
        }))
        .map(line => line.trim())
        .filter(Boolean);
}

function readingWords(text) {
    return text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[’'\-][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*/gu) ?? [];
}

function playbackTimeline(text, { generated = false, segments, lang = 'auto', pacing = 'syllables' } = {}) {
    let totalUnits = 0;
    let wordCount = 0;
    let totalPauseMs = 0;
    const defaultLang = lang === 'auto' ? (segments ? 'en' : guessScriptLanguage(text) ?? 'en') : lang;
    const source = segments ?? text.split(/(?:\r?\n)[ \t]*(?:\r?\n)+/).map(text => ({ text }));
    const lines = source.flatMap((segment, section) =>
        practiceSentences(segment.text, generated).map(sentence => ({
            sentence,
            section,
            lang: segment.lang ?? (lang === 'auto' ? guessScriptLanguage(sentence) ?? defaultLang : defaultLang)
        })));
    const hasHeadings = lines.some(line => line.sentence.startsWith('#'));
    let slide = 0;
    const sentences = lines.map(({ sentence, lang, section }) => {
        if (sentence.startsWith('#') && totalUnits + totalPauseMs > 0) slide++;
        const pause = pauseCueSeconds(sentence);
        const startPauseMs = totalPauseMs;
        totalPauseMs += (pause ?? 0) * 1000;
        const startUnits = totalUnits;
        const group = hasHeadings ? slide : section;
        if (pause !== null) {
            return { text: sentence, lang, section: group, words: [sentence], wordCount: 0,
                offsets: [totalUnits], startUnits, endUnits: totalUnits, startPauseMs, pauseMs: pause * 1000, cue: true };
        }
        const words = sentence.match(/\S+/g) ?? [];
        const sentenceWords = readingWords(sentence).length;
        wordCount += sentenceWords;
        const offsets = words.map((word, index) => {
            const offset = totalUnits;
            totalUnits += pacing === 'words' ? readingWords(word).length || 0.25 : readingWeight(word, lang);
            if (index === words.length - 1 && /[.!?](?:[ \t\u00a0\u202f]*[»”]|["'])?$/.test(sentence)) totalUnits += 0.65;
            return offset;
        });
        return { text: sentence, lang, section: group, wordCount: sentenceWords, words, offsets,
            startUnits, endUnits: totalUnits, startPauseMs, pauseMs: 0 };
    });
    // Normalize each language to WPM, retaining relative syllable and punctuation weights.
    const counts = { en: { words: 0, units: 0 }, fr: { words: 0, units: 0 } };
    for (const sentence of sentences) {
        counts[sentence.lang].words += sentence.wordCount;
        counts[sentence.lang].units += sentence.endUnits - sentence.startUnits;
    }
    totalUnits = 0;
    for (const sentence of sentences) {
        const { words, units } = counts[sentence.lang];
        const scale = units ? words / units : 0;
        sentence.offsets = sentence.offsets.map(offset => totalUnits + (offset - sentence.startUnits) * scale);
        const length = (sentence.endUnits - sentence.startUnits) * scale;
        sentence.startUnits = totalUnits;
        totalUnits += length;
        sentence.endUnits = totalUnits;
    }
    return { sentences, totalUnits, unitsToWords: 1, wordCount, totalPauseMs };
}

function spokenMetrics(text, wpm = 135) {
    let words = 0;
    let seconds = 0;
    for (const sentence of practiceSentences(text, true)) {
        const pause = pauseCueSeconds(sentence);
        if (pause !== null) seconds += pause;
        else words += readingWords(sentence).length;
    }
    return { words, seconds: seconds + words * 60 / wpm };
}

function timelineSummary(timeline, wpm) {
    const scale = timeline.unitsToWords * 60000 / wpm;
    const totals = { en: { words: 0, ms: 0 }, fr: { words: 0, ms: 0 } };
    const blocks = [];
    const sections = [];
    for (const sentence of timeline.sentences) {
        const { lang, section, wordCount, startUnits, endUnits, pauseMs } = sentence;
        const ms = (endUnits - startUnits) * scale + pauseMs;
        totals[lang].words += wordCount;
        totals[lang].ms += ms;
        if (blocks.at(-1)?.lang !== lang) blocks.push({ lang, label: sentence.text, ms: 0 });
        if (!sections[section]) sections[section] = { label: sentence.text, lang, ms: 0 };
        blocks.at(-1).ms += ms;
        sections[section].ms += ms;
    }
    return { totals, blocks, sections, totalMs: timeline.totalUnits * scale + timeline.totalPauseMs };
}

function voiceMatch(expected, spoken) {
    const titles = { doctor: 'dr', docteur: 'dr', mister: 'mr', monsieur: 'm', madame: 'mme' };
    const key = text => {
        const normalized = text.toLowerCase().normalize('NFD').replace(/\p{M}|[’']/gu, '');
        return Object.hasOwn(titles, normalized) ? titles[normalized] : normalized;
    };
    const heard = readingWords(spoken).map(key);
    let match = 0;
    for (let start = 0; start < heard.length; start++) {
        let consumed = 0;
        let cursor = start;
        for (const token of expected) {
            const words = readingWords(token).map(key);
            if (!words.every((word, index) => word === heard[cursor + index])) break;
            consumed++;
            cursor += words.length;
            if (cursor > start && (consumed >= 2 || words.some(word => word.length >= 4) ||
                consumed === expected.length)) match = Math.max(match, consumed);
        }
    }
    return match;
}

class PracticeController {
    constructor({ savedSpeed, saveSpeed, onTimingChange }) {
        const byId = id => document.getElementById(id);
        this.dialog = byId('practice-modal');
        this.window = byId('teleprompter-window');
        this.previous = byId('practice-prev-text');
        this.current = byId('practice-current-text');
        this.next = byId('practice-next-text');
        this.playButton = byId('practice-play-btn');
        this.pauseButton = byId('practice-pause-btn');
        this.compactSettings = byId('compact-practice-settings');
        this.wpm = byId('wpm-slider');
        if (Number(savedSpeed) >= Number(this.wpm.min) && Number(savedSpeed) <= Number(this.wpm.max)) {
            this.wpm.value = savedSpeed;
        }
        this.wpmDisplay = byId('wpm-display');
        this.countdown = byId('countdown-overlay');
        this.countdownNumber = byId('countdown-number');
        this.useCountdown = byId('countdown-checkbox');
        this.pauseOnSlide = byId('pause-slide-checkbox');
        this.currentTimer = byId('timer-current');
        this.remainingTimer = byId('timer-remaining');
        this.totalTimer = byId('timer-total');
        this.editScript = byId('edit-custom-script');
        this.paceDialog = byId('pace-modal');
        this.paceText = byId('pace-sample');
        this.paceResult = byId('pace-result');
        this.paceMeasure = byId('pace-measure-btn');
        this.paceApply = byId('pace-apply-btn');
        this.sampleLanguage = byId('pace-sample-language');
        this.pacing = byId('pacing-mode');
        this.rehearsalDialog = byId('rehearsal-modal');
        this.rehearsalBudget = byId('rehearsal-budget');
        this.rehearsalSummary = byId('rehearsal-summary');
        this.rehearsalSections = byId('rehearsal-sections');
        this.rehearsalHistory = byId('rehearsal-history');
        this.rehearsalHistoryList = byId('rehearsal-history-list');
        this.targetIndicator = byId('rehearsal-target-indicator');
        this.onTimingChange = onTimingChange;
        this.targetMinutes = 0;
        this.sectionTargets = [];
        this.runs = [];
        this.paceButtons = document.querySelectorAll('button[data-pace]');
        this.fontSize = 240;
        this.timeline = playbackTimeline('');
        this.timer = null;
        this.playing = false;
        this.renderedSentence = null;
        this.renderedWord = -1;
        this.voiceButton = byId('voice-follow-btn');
        this.voiceStatus = byId('voice-status');
        this.voiceEnabled = false;
        this.voicePending = false;
        this.voiceButton.addEventListener('click', () => this.toggleVoice());
        this.pacing.addEventListener('change', () => this.changePacing());
        this.sampleLanguage.addEventListener('change', () => this.prepareSample());
        byId('rehearsal-plan-btn').addEventListener('click', () => {
            this.pause(false);
            this.renderRehearsal();
            this.rehearsalDialog.showModal();
        });
        byId('rehearsal-close').addEventListener('click', () => this.rehearsalDialog.close());
        this.rehearsalBudget.addEventListener('change', () => {
            this.targetMinutes = Math.max(0, Math.min(240, Number(this.rehearsalBudget.value) || 0));
            this.renderRehearsal();
            this.renderTimers();
            this.onTimingChange();
        });

        this.playButton.addEventListener('click', () => this.start());
        this.pauseButton.addEventListener('click', () => this.userPause());
        this.compactSettings.addEventListener('click', () => {
            const open = this.compactSettings.getAttribute('aria-expanded') === 'true';
            this.compactSettings.setAttribute('aria-expanded', String(!open));
        });
        byId('practice-reset-btn').addEventListener('click', () => this.reset());
        byId('close-practice-btn').addEventListener('click', () => this.dialog.close());
        byId('font-increase-btn').addEventListener('click', () => this.changeFontSize(20));
        byId('font-decrease-btn').addEventListener('click', () => this.changeFontSize(-20));
        byId('practice-prev-btn').addEventListener('click', () => this.skip(-1));
        byId('practice-next-btn').addEventListener('click', () => this.skip(1));
        this.wpm.addEventListener('input', () => {
            if (this.playing && this.countdown.hidden) this.continuePlayback();
            this.updatePaceSelection();
            this.renderTimers();
            this.onTimingChange();
        });
        this.dialog.addEventListener('cancel', () => this.pause(false));
        this.wpm.addEventListener('change', () => saveSpeed(this.wpm.value));
        this.dialog.addEventListener('close', () => {
            if (!this.dialog.open) {
                this.pause(false);
                this.voiceEnabled = false;
                this.voiceButton.setAttribute('aria-pressed', 'false');
            }
        });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && this.dialog.open) this.pause(false);
        });
        this.dialog.addEventListener('keydown', event => this.handleKey(event));
        byId('choose-pace-btn').addEventListener('click', () => this.openPaceDialog());
        byId('close-pace-btn').addEventListener('click', () => this.paceDialog.close());
        for (const button of this.paceButtons) {
            button.addEventListener('click', () => this.applyPace(practicePaces[button.dataset.pace]));
        }
        this.updatePaceSelection();
        this.paceMeasure.addEventListener('click', () => this.measurePace());
        this.paceApply.addEventListener('click', () => this.applyPace(this.measuredSpeed));
    }

    setTranslations(t) {
        this.t = t;
        this.render();
    }

    openScript(text, options = {}) {
        if (this.script?.text !== text) {
            this.runs = [];
            this.actualSectionMs = [];
        }
        this.script = { text, options };
        this.timeline = playbackTimeline(text, { ...options, pacing: this.pacing.value });
        if (!this.timeline.sentences.length) return;
        this.editScript.hidden = Boolean(options.generated);
        this.compactSettings.setAttribute('aria-expanded', 'false');
        this.setVoiceStatus(null);
        this.pauseOnSlide.disabled = !this.timeline.sentences.some(sentence => sentence.text.startsWith('#'));
        this.reset();
        this.dialog.showModal();
        this.window.focus();
    }

    openPaceDialog() {
        this.pause(false);
        this.prepareSample();
        this.paceDialog.showModal();
    }

    prepareSample() {
        const { sentences } = this.timeline;
        const lang = this.sampleLanguage.value;
        const excerpt = [];
        let count = 0;
        for (const sentence of sentences) {
            if (sentence.text.startsWith('#') || !sentence.wordCount || (lang !== 'auto' && lang !== sentence.lang)) continue;
            excerpt.push(sentence.text);
            count += sentence.wordCount;
            if (count >= 60) break;
        }
        this.sampleWords = count;
        this.paceText.textContent = excerpt.join(' ');
        if (lang === 'auto') this.paceText.removeAttribute('lang');
        else this.paceText.lang = lang;
        this.sampleStart = null;
        this.paceMeasure.disabled = count < 8;
        this.paceMeasure.textContent = this.t.paceStart;
        this.paceApply.hidden = true;
        this.paceResult.textContent = count < 8 ? this.t.paceShort : '';
    }

    restoreSettings(settings) {
        if (!settings) return;
        const speed = Math.round(Number(settings.wpm));
        if (speed >= 60 && speed <= 220) {
            this.wpm.value = speed;
            this.updatePaceSelection();
        }
        if (['words', 'syllables', 'phrases', 'manual'].includes(settings.mode)) this.pacing.value = settings.mode;
        this.targetMinutes = Math.max(0, Math.min(240, Number(settings.targetMinutes) || 0));
        this.sectionTargets = Array.isArray(settings.sectionTargets)
            ? settings.sectionTargets.map(value => Math.max(0, Math.min(14400, Number(value) || 0))) : [];
    }

    changePacing() {
        this.pause();
        if (!this.script) return;
        this.saveRun();
        this.timeline = playbackTimeline(this.script.text, { ...this.script.options, pacing: this.pacing.value });
        this.reset(false);
        this.onTimingChange();
    }

    recordSection() {
        if (this.sectionStarted == null) return;
        const section = this.timeline.sentences[this.index]?.section;
        if (section !== undefined) {
            this.actualSectionMs[section] = (this.actualSectionMs[section] ?? 0) + performance.now() - this.sectionStarted;
        }
        this.sectionStarted = null;
    }

    userPause() {
        this.pauses++;
        this.pause();
    }

    rehearsalTiming() {
        const wpm = Number(this.wpm.value);
        if (this.timingCache?.timeline !== this.timeline || this.timingCache.wpm !== wpm) {
            this.timingCache = { timeline: this.timeline, wpm, summary: timelineSummary(this.timeline, wpm) };
        }
        return this.timingCache.summary;
    }

    saveRun() {
        const actual = this.actualSectionMs?.reduce((sum, ms) => sum + ms, 0) ?? 0;
        if (!actual || !this.runMode) return;
        this.runs.push({ actual, planned: this.runPlannedMs, mode: this.runMode, wpm: this.runWpm,
            pauses: this.pauses, rewinds: this.rewinds });
        this.runs = this.runs.slice(-8);
    }

    renderRehearsal() {
        const { sections, totalMs } = this.rehearsalTiming();
        const actual = this.actualSectionMs.reduce((sum, ms) => sum + ms, 0);
        const clock = ms => this.formatClock(Math.round(ms / 1000));
        this.rehearsalBudget.value = this.targetMinutes || '';
        this.rehearsalSummary.textContent = this.t.rehearsalResult(clock(totalMs), clock(actual), this.pauses, this.rewinds) +
            (this.targetMinutes ? ' ' + this.t.rehearsalTarget(clock(this.targetMinutes * 60000)) : '');
        this.rehearsalSections.replaceChildren(...sections.flatMap((section, index) => {
            if (!section) return [];
            const row = document.createElement('li');
            const title = document.createElement('strong');
            title.lang = section.lang;
            title.textContent = section.label.length > 70 ? section.label.slice(0, 67) + '…' : section.label;
            const detail = document.createElement('span');
            const target = this.sectionTargets[index] ||
                (this.targetMinutes && totalMs ? section.ms / totalMs * this.targetMinutes * 60 : 0);
            detail.textContent = this.t.rehearsalSection(clock(section.ms), clock(this.actualSectionMs[index] ?? 0)) +
                (target ? ' · ' + this.t.rehearsalTarget(clock(target * 1000)) : '');
            const label = document.createElement('label');
            label.textContent = this.t.rehearsalSectionTarget;
            const input = document.createElement('input');
            input.type = 'number';
            input.min = '0';
            input.max = '14400';
            input.value = this.sectionTargets[index] || '';
            if (this.targetMinutes && totalMs) {
                input.placeholder = Math.round(section.ms / totalMs * this.targetMinutes * 60);
            }
            input.addEventListener('change', () => {
                this.sectionTargets[index] = Math.max(0, Math.min(14400, Number(input.value) || 0));
                input.value = this.sectionTargets[index] || '';
                const next = this.sectionTargets[index] ||
                    (this.targetMinutes && totalMs ? section.ms / totalMs * this.targetMinutes * 60 : 0);
                detail.textContent = this.t.rehearsalSection(clock(section.ms), clock(this.actualSectionMs[index] ?? 0)) +
                    (next ? ' · ' + this.t.rehearsalTarget(clock(next * 1000)) : '');
                this.renderTimers();
                this.onTimingChange();
            });
            label.append(input);
            row.append(title, detail, label);
            return [row];
        }));
        const names = {
            words: this.t.pacingWords, syllables: this.t.pacingSyllables,
            phrases: this.t.pacingPhrases, manual: this.t.pacingManual, voice: this.t.voiceFollow
        };
        this.rehearsalHistory.hidden = !this.runs.length;
        this.rehearsalHistoryList.replaceChildren(...this.runs.map(run => {
            const row = document.createElement('li');
            row.textContent = `${names[run.mode]} · ${run.wpm} ${this.t.wpmUnit} · ` +
                this.t.rehearsalResult(clock(run.planned), clock(run.actual), run.pauses, run.rewinds);
            return row;
        }));
    }

    measurePace() {
        if (this.sampleStart === null) {
            this.sampleStart = performance.now();
            this.paceMeasure.textContent = this.t.paceStop;
            this.paceApply.hidden = true;
            this.paceResult.textContent = this.t.paceMeasuring;
            return;
        }
        const seconds = (performance.now() - this.sampleStart) / 1000;
        this.sampleStart = null;
        this.paceMeasure.textContent = this.t.paceStart;
        if (seconds < 3) {
            this.paceResult.textContent = this.t.paceTooFast;
            return;
        }
        const speed = Math.round(this.sampleWords * 60 / seconds);
        this.measuredSpeed = Math.min(Number(this.wpm.max), Math.max(Number(this.wpm.min), speed));
        const result = this.t.paceResult(speed, this.measuredSpeed);
        this.paceResult.textContent = speed > 160 ? `${result} ${this.t.paceFastAdvice}` : result;
        this.paceApply.hidden = false;
    }

    applyPace(speed) {
        this.wpm.value = speed;
        this.wpm.dispatchEvent(new Event('input'));
        this.wpm.dispatchEvent(new Event('change'));
        if (this.paceDialog.open) this.paceDialog.close();
    }

    setVoiceStatus(key) {
        this.voiceStatus.hidden = !key;
        this.voiceStatus.textContent = key ? this.t[key] : '';
    }

    async toggleVoice() {
        if (this.voicePending) return;
        this.pause();
        if (this.voiceEnabled) {
            this.voiceEnabled = false;
            this.voiceButton.setAttribute('aria-pressed', 'false');
            this.setVoiceStatus(null);
            return;
        }
        const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
        if (!Recognition?.available || !('processLocally' in Recognition.prototype)) {
            this.setVoiceStatus('voiceUnavailable');
            return;
        }
        const script = this.script;
        const langs = [...new Set(this.timeline.sentences.filter(sentence => sentence.wordCount)
            .map(sentence => sentence.lang === 'fr' ? 'fr-FR' : 'en-US'))];
        this.voicePending = true;
        this.setVoiceStatus('voiceChecking');
        try {
            const options = { langs, processLocally: true };
            const available = await Recognition.available(options);
            if (!this.dialog.open || this.script !== script) return;
            if (available === 'downloadable') {
                if (!Recognition.install || !window.confirm(this.t.voiceInstall)) {
                    this.setVoiceStatus('voiceUnavailable');
                    return;
                }
                if (!await Recognition.install(options)) throw new Error('Language pack unavailable');
            } else if (available !== 'available') {
                this.setVoiceStatus(available === 'downloading' ? 'voiceChecking' : 'voiceUnavailable');
                return;
            }
            if (!this.dialog.open || this.script !== script) return;
            this.recognitionClass = Recognition;
            this.voiceEnabled = true;
            this.voiceButton.setAttribute('aria-pressed', 'true');
            this.setVoiceStatus('voiceReady');
        } catch {
            if (this.dialog.open && this.script === script) this.setVoiceStatus('voiceUnavailable');
        } finally {
            this.voicePending = false;
        }
    }

    stopListening() {
        const recognition = this.recognition;
        this.recognition = null;
        recognition?.abort();
    }

    listenFor(lang) {
        if (this.recognition?.lang === (lang === 'fr' ? 'fr-FR' : 'en-US')) return;
        this.stopListening();
        const recognition = new this.recognitionClass();
        recognition.lang = lang === 'fr' ? 'fr-FR' : 'en-US';
        recognition.processLocally = true;
        recognition.continuous = true;
        recognition.onresult = event => {
            if (this.recognition !== recognition || !this.playing) return;
            const words = this.timeline.sentences[this.index]?.words.slice(this.wordIndex) ?? [];
            const heard = Array.from(event.results).slice(event.resultIndex)
                .filter(result => result.isFinal).map(result => result[0].transcript).join(' ');
            const count = voiceMatch(words, heard);
            if (count) this.advanceWords(count);
        };
        recognition.onerror = () => {
            if (this.recognition !== recognition) return;
            this.pause();
            this.voiceEnabled = false;
            this.voiceButton.setAttribute('aria-pressed', 'false');
            this.setVoiceStatus('voiceError');
        };
        recognition.onend = () => {
            if (this.recognition !== recognition || !this.playing) return;
            this.recognition = null;
            this.listenFor(lang);
        };
        this.recognition = recognition;
        try {
            if (recognition.processLocally !== true) throw new Error('Require local recognition');
            recognition.start();
            this.setVoiceStatus('voiceListening');
        } catch {
            recognition.onerror();
        }
    }

    updatePaceSelection() {
        const speed = Number(this.wpm.value);
        for (const button of this.paceButtons) {
            button.setAttribute('aria-pressed', String(practicePaces[button.dataset.pace] === speed));
        }
    }

    handleKey(event) {
        const isInput = event.target.matches('input, textarea, select');
        if (isInput || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.code === 'Space' && !event.target.closest('button')) {
            event.preventDefault();
            if (!event.repeat) this.playing ? this.userPause() : this.start();
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            this.skip(event.key === 'ArrowLeft' ? -1 : 1);
        }
    }

    reset(keepRun = true) {
        this.pause(false);
        if (keepRun) this.saveRun();
        this.index = 0;
        this.wordIndex = 0;
        this.elapsedMs = 0;
        this.started = false;
        this.actualSectionMs = [];
        this.sectionStarted = null;
        this.pauses = 0;
        this.rewinds = 0;
        this.runMode = null;
        this.render();
    }

    setPlaying(playing, moveFocus = true) {
        const oldButton = this.playing ? this.pauseButton : this.playButton;
        const hadFocus = document.activeElement === oldButton;
        this.playing = playing;
        this.playButton.style.display = playing ? 'none' : 'inline-flex';
        this.pauseButton.style.display = playing ? 'inline-flex' : 'none';
        if (moveFocus && hadFocus) (playing ? this.pauseButton : this.playButton).focus();
    }

    pause(moveFocus = true) {
        this.recordSection();
        this.stopListening();
        clearTimeout(this.timer);
        this.timer = null;
        this.countdown.hidden = true;
        this.setPlaying(false, moveFocus);
    }

    start() {
        if (this.playing || !this.timeline.sentences.length) return;
        if (this.index >= this.timeline.sentences.length) this.reset();
        if (!this.runMode) {
            this.runMode = this.voiceEnabled ? 'voice' : this.pacing.value;
            this.runWpm = Number(this.wpm.value);
            this.runPlannedMs = this.plannedMs;
        }
        this.setPlaying(true);
        if (!this.started && this.useCountdown.checked) {
            this.runCountdown(3);
            return;
        }
        this.continuePlayback();
    }

    runCountdown(seconds) {
        this.countdown.hidden = false;
        this.countdownNumber.textContent = seconds;
        this.timer = setTimeout(() => {
            if (seconds > 1) {
                this.runCountdown(seconds - 1);
                return;
            }
            this.countdown.hidden = true;
            this.continuePlayback();
        }, 1000);
    }

    continuePlayback() {
        clearTimeout(this.timer);
        this.started = true;
        this.sectionStarted ??= performance.now();
        const sentence = this.timeline.sentences[this.index];
        if (this.voiceEnabled && !sentence.cue && sentence.wordCount) {
            this.listenFor(sentence.lang);
            if (this.playing) this.timer = setInterval(() => this.renderTimers(), 250);
            return;
        }
        this.stopListening();
        if (this.pacing.value === 'manual' && !this.voiceEnabled) {
            this.renderTimers();
            this.timer = setInterval(() => this.renderTimers(), 250);
            return;
        }
        const phrase = this.pacing.value === 'phrases';
        const endUnits = phrase ? sentence.endUnits : sentence.offsets[this.wordIndex + 1] ?? sentence.endUnits;
        const delay = (endUnits - sentence.offsets[this.wordIndex]) * this.msPerUnit + sentence.pauseMs;
        this.timer = setTimeout(() => {
            this.elapsedMs += delay;
            this.advanceWords(phrase ? sentence.words.length : 1);
        }, delay);
    }

    advanceWords(count) {
        const sentence = this.timeline.sentences[this.index];
        this.wordIndex += count;
        if (this.wordIndex >= sentence.words.length) {
            const next = this.timeline.sentences[this.index + 1];
            if (!next || next.section !== sentence.section) this.recordSection();
            this.index++;
            this.wordIndex = 0;
            if (!next || (this.pauseOnSlide.checked && next.text.startsWith('#'))) this.pause();
        }
        this.render();
        if (this.playing) this.continuePlayback();
    }

    skip(direction) {
        const { sentences } = this.timeline;
        if (!sentences.length) return;
        const manual = this.pacing.value === 'manual' || this.voiceEnabled;
        const last = manual && this.playing ? sentences.length : sentences.length - 1;
        const index = Math.max(0, Math.min(last, this.index + direction));
        if (index === this.index) return;
        if (direction < 0) this.rewinds++;
        const resume = this.playing && this.countdown.hidden && index < sentences.length;
        this.recordSection();
        if (!resume) this.pause();
        this.index = index;
        this.wordIndex = 0;
        this.started = index !== 0 || this.started;
        const sentence = sentences[index];
        this.elapsedMs = sentence
            ? sentence.startUnits * this.msPerUnit + sentence.startPauseMs
            : this.timeline.totalUnits * this.msPerUnit + this.timeline.totalPauseMs;
        this.render();
        if (resume) this.continuePlayback();
    }

    get msPerUnit() {
        return 60000 * this.timeline.unitsToWords / Number(this.wpm.value);
    }

    get plannedMs() {
        return this.timeline.totalUnits * this.msPerUnit + this.timeline.totalPauseMs;
    }

    changeFontSize(delta) {
        this.fontSize = Math.max(100, Math.min(500, this.fontSize + delta));
        this.window.style.setProperty('--teleprompter-font-size', `${this.fontSize}%`);
    }

    render() {
        const { sentences } = this.timeline;
        const sentence = sentences[this.index];
        this.current.classList.toggle('phrase-focus', Boolean(sentence) &&
            (this.pacing.value === 'phrases' || (this.pacing.value === 'manual' && !this.voiceEnabled)));
        if (sentence !== this.renderedSentence) {
            const previous = sentences[this.index - 1];
            const next = sentences[this.index + 1];
            const display = entry => entry?.cue ? this.t.pauseCue(entry.pauseMs / 1000) : entry?.text ?? '';
            const language = entry => entry && !entry.cue ? entry.lang : document.documentElement.lang;
            this.previous.lang = language(previous);
            this.current.lang = language(sentence);
            this.next.lang = language(next);
            this.previous.textContent = display(previous);
            this.next.textContent = display(next);
            const words = document.createDocumentFragment();
            sentence?.words.forEach((word, index) => {
                if (index) words.append(' ');
                const span = document.createElement('span');
                span.className = index < this.wordIndex ? 'practice-word spoken' : 'practice-word';
                span.textContent = sentence.cue ? display(sentence) : word;
                words.append(span);
            });
            this.current.replaceChildren(words);
            this.renderedSentence = sentence;
        } else if (this.renderedWord > this.wordIndex) {
            for (let index = this.wordIndex; index <= this.renderedWord; index++) {
                this.current.children[index]?.classList.remove('active', 'spoken');
            }
        } else if (this.renderedWord < this.wordIndex) {
            this.current.children[this.renderedWord]?.classList.replace('active', 'spoken');
        }
        if (sentence) {
            const word = this.current.children[this.wordIndex];
            word?.classList.add('active');
            if (word && this.dialog.open) {
                const bounds = word.getBoundingClientRect();
                const viewport = this.window.getBoundingClientRect();
                if (bounds.top < viewport.top || bounds.bottom > viewport.bottom) {
                    this.window.scrollTop += bounds.top - viewport.top - viewport.height / 3;
                }
            }
        } else if (sentences.length) {
            this.current.textContent = this.t.endOfSession;
        }
        this.renderedWord = this.wordIndex;
        this.renderTimers();
    }

    renderTimers() {
        const sentence = this.timeline.sentences[this.index];
        const units = sentence ? this.timeline.totalUnits - sentence.offsets[this.wordIndex] : 0;
        const remainingMs = units * this.msPerUnit + (sentence ? this.timeline.totalPauseMs - sentence.startPauseMs : 0);
        const manual = this.pacing.value === 'manual' || this.voiceEnabled;
        const actual = this.actualSectionMs?.reduce((sum, ms) => sum + ms, 0) ?? 0;
        const elapsed = manual ? actual + (this.sectionStarted == null ? 0 : performance.now() - this.sectionStarted)
            : this.elapsedMs || 0;
        this.wpmDisplay.textContent = `${this.wpm.value} ${this.t?.wpmUnit ?? 'WPM'}`;
        this.currentTimer.textContent = this.formatClock(Math.floor(elapsed / 1000));
        this.remainingTimer.textContent = this.formatClock(Math.ceil(remainingMs / 1000));
        this.totalTimer.textContent = this.formatClock(Math.ceil((manual ? this.plannedMs : elapsed + remainingMs) / 1000));
        if (!manual && !sentence && this.timeline.sentences.length) this.currentTimer.textContent = this.totalTimer.textContent;
        const hasTarget = Boolean(this.targetMinutes || this.sectionTargets.some(Boolean)) && Boolean(sentence);
        this.targetIndicator.hidden = !hasTarget;
        if (hasTarget) {
            const section = this.rehearsalTiming().sections[sentence.section];
            const target = this.sectionTargets[sentence.section] ||
                (this.targetMinutes && this.plannedMs ? section.ms / this.plannedMs * this.targetMinutes * 60 : 0);
            const now = (this.actualSectionMs[sentence.section] ?? 0) +
                (this.sectionStarted == null ? 0 : performance.now() - this.sectionStarted);
            this.targetIndicator.hidden = !target;
            if (target) this.targetIndicator.textContent = this.t.rehearsalProgress(
                this.formatClock(Math.floor(now / 1000)), this.formatClock(Math.round(target)));
        }
    }

    formatClock(seconds) {
        return [Math.floor(seconds / 60), seconds % 60].map(part => String(part).padStart(2, '0')).join(':');
    }
}
