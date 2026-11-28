function tokenizeWords(text) {
    return text.match(/«[^»]+»|\S+/g) || [];
}

function readingWeight(word) {
    const length = (word.match(/[\p{L}\p{N}]/gu) ?? []).length;
    const emphasis = length ? Math.min(1.7, 0.72 + length * 0.065) : 0.25;
    return emphasis + (/[,;:—][”»"']?$/.test(word) ? 0.4 : 0);
}

function practiceSentences(text, generated) {
    return text
        .split(/\r\n?|\n/)
        .filter(line => !generated || !/^\s*(?:\*{3,}|-{3,})\s*$/.test(line))
        .flatMap(line => /^\s*#/.test(line) ? [line] : line.match(/.*?[.!?]+(?:[ \t\u00a0\u202f]*[»”]|["'])?(?=\s|$)|.+$/g) ?? [])
        .map(line => line.trim())
        .filter(Boolean);
}

function readingWords(text) {
    return text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[’'\-][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*/gu) ?? [];
}

function playbackTimeline(text, generated = false) {
    let totalUnits = 0;
    let wordCount = 0;
    const sentences = practiceSentences(text, generated).map(sentence => {
        const words = sentence.match(/\S+/g) ?? [];
        wordCount += readingWords(sentence).length;
        const startUnits = totalUnits;
        const offsets = words.map((word, index) => {
            const offset = totalUnits;
            totalUnits += readingWeight(word);
            if (index === words.length - 1 && /[.!?](?:[ \t\u00a0\u202f]*[»”]|["'])?$/.test(sentence)) totalUnits += 0.65;
            return offset;
        });
        return { text: sentence, words, offsets, startUnits, endUnits: totalUnits };
    });
    // Preserve the selected average WPM over the script, including punctuation pauses.
    const unitsToWords = totalUnits ? (wordCount || sentences.length) / totalUnits : 1;
    return { sentences, totalUnits, unitsToWords };
}

class PracticeController {
    constructor({ savedSpeed, saveSpeed }) {
        const byId = id => document.getElementById(id);
        this.dialog = byId('practice-modal');
        this.window = byId('teleprompter-window');
        this.previous = byId('practice-prev-text');
        this.current = byId('practice-current-text');
        this.next = byId('practice-next-text');
        this.playButton = byId('practice-play-btn');
        this.pauseButton = byId('practice-pause-btn');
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
        this.fontSize = 240;
        this.timeline = playbackTimeline('');
        this.timer = null;
        this.playing = false;
        this.renderedSentence = null;
        this.renderedWord = -1;

        this.playButton.addEventListener('click', () => this.start());
        this.pauseButton.addEventListener('click', () => this.pause());
        byId('practice-reset-btn').addEventListener('click', () => this.reset());
        byId('close-practice-btn').addEventListener('click', () => this.dialog.close());
        byId('font-increase-btn').addEventListener('click', () => this.changeFontSize(20));
        byId('font-decrease-btn').addEventListener('click', () => this.changeFontSize(-20));
        byId('practice-prev-btn').addEventListener('click', () => this.skip(-1));
        byId('practice-next-btn').addEventListener('click', () => this.skip(1));
        this.wpm.addEventListener('input', () => {
            if (this.playing && this.countdown.hidden) this.scheduleWord();
            this.renderTimers();
        });
        this.dialog.addEventListener('cancel', () => this.pause(false));
        this.wpm.addEventListener('change', () => saveSpeed(this.wpm.value));
        this.dialog.addEventListener('close', () => {
            if (!this.dialog.open) this.pause(false);
        });
        this.dialog.addEventListener('keydown', event => this.handleKey(event));
        byId('choose-pace-btn').addEventListener('click', () => this.openPaceDialog());
        byId('close-pace-btn').addEventListener('click', () => this.paceDialog.close());
        byId('pace-presets').addEventListener('click', event => {
            const speed = event.target.closest('button')?.dataset.speed;
            if (speed) this.applyPace(Number(speed));
        });
        this.paceMeasure.addEventListener('click', () => this.measurePace());
        this.paceApply.addEventListener('click', () => this.applyPace(this.measuredSpeed));
    }

    setTranslations(t) {
        this.t = t;
        this.render();
    }

    openScript(text, { generated = false } = {}) {
        this.timeline = playbackTimeline(text, generated);
        if (!this.timeline.sentences.length) return;
        this.editScript.hidden = generated;
        this.pauseOnSlide.disabled = !this.timeline.sentences.some(sentence => sentence.text.startsWith('#'));
        this.reset();
        this.dialog.showModal();
        this.window.focus();
    }

    openPaceDialog() {
        this.pause(false);
        const { sentences } = this.timeline;
        const excerpt = [];
        let count = 0;
        for (const sentence of sentences) {
            if (sentence.text.startsWith('#')) continue;
            for (const word of sentence.words) {
                excerpt.push(word);
                count += readingWords(word).length;
                if (count >= 60) break;
            }
            if (count >= 60) break;
        }
        this.sampleWords = count;
        this.paceText.textContent = excerpt.join(' ');
        this.sampleStart = null;
        this.paceMeasure.disabled = count < 8;
        this.paceMeasure.textContent = this.t.paceStart;
        this.paceApply.hidden = true;
        this.paceResult.textContent = count < 8 ? this.t.paceShort : '';
        this.paceDialog.showModal();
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
        this.paceDialog.close();
    }

    handleKey(event) {
        const isInput = event.target.matches('input, textarea, select');
        if (isInput || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.code === 'Space' && !event.target.closest('button')) {
            event.preventDefault();
            if (!event.repeat) this.playing ? this.pause() : this.start();
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            this.skip(event.key === 'ArrowLeft' ? -1 : 1);
        }
    }

    reset() {
        this.pause(false);
        this.index = 0;
        this.wordIndex = 0;
        this.elapsedMs = 0;
        this.started = false;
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
        clearTimeout(this.timer);
        this.timer = null;
        this.countdown.hidden = true;
        this.setPlaying(false, moveFocus);
    }

    start() {
        if (this.playing || !this.timeline.sentences.length) return;
        if (this.index >= this.timeline.sentences.length) this.reset();
        this.setPlaying(true);
        if (!this.started && this.useCountdown.checked) {
            this.runCountdown(3);
            return;
        }
        this.scheduleWord();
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
            this.scheduleWord();
        }, 1000);
    }

    scheduleWord() {
        clearTimeout(this.timer);
        this.started = true;
        const sentence = this.timeline.sentences[this.index];
        const endUnits = sentence.offsets[this.wordIndex + 1] ?? sentence.endUnits;
        const delay = (endUnits - sentence.offsets[this.wordIndex]) * this.msPerUnit;
        this.timer = setTimeout(() => {
            this.elapsedMs += delay;
            this.wordIndex++;
            if (this.wordIndex === sentence.words.length) {
                this.index++;
                this.wordIndex = 0;
                const next = this.timeline.sentences[this.index];
                if (!next || (this.pauseOnSlide.checked && next.text.startsWith('#'))) this.pause();
            }
            this.render();
            if (this.playing) this.scheduleWord();
        }, delay);
    }

    skip(direction) {
        const { sentences } = this.timeline;
        if (!sentences.length) return;
        const index = Math.max(0, Math.min(sentences.length - 1, this.index + direction));
        if (index === this.index) return;
        const resume = this.playing && this.countdown.hidden;
        if (!resume) this.pause();
        this.index = index;
        this.wordIndex = 0;
        this.started = index !== 0 || this.started;
        this.elapsedMs = sentences[index].startUnits * this.msPerUnit;
        this.render();
        if (resume) this.scheduleWord();
    }

    get msPerUnit() {
        return 60000 * this.timeline.unitsToWords / Number(this.wpm.value);
    }

    changeFontSize(delta) {
        this.fontSize = Math.max(100, Math.min(500, this.fontSize + delta));
        this.window.style.setProperty('--teleprompter-font-size', `${this.fontSize}%`);
    }

    render() {
        const { sentences } = this.timeline;
        const sentence = sentences[this.index];
        if (sentence !== this.renderedSentence) {
            this.previous.textContent = sentences[this.index - 1]?.text ?? '';
            this.next.textContent = sentences[this.index + 1]?.text ?? '';
            const words = document.createDocumentFragment();
            sentence?.words.forEach((word, index) => {
                if (index) words.append(' ');
                const span = document.createElement('span');
                span.className = index < this.wordIndex ? 'practice-word spoken' : 'practice-word';
                span.textContent = word;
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
        const remainingMs = units * this.msPerUnit;
        this.wpmDisplay.textContent = `${this.wpm.value} ${this.t?.wpmUnit ?? 'WPM'}`;
        this.currentTimer.textContent = this.formatClock(Math.floor(this.elapsedMs / 1000) || 0);
        this.remainingTimer.textContent = this.formatClock(Math.ceil(remainingMs / 1000));
        this.totalTimer.textContent = this.formatClock(Math.ceil(((this.elapsedMs || 0) + remainingMs) / 1000));
        if (!sentence && this.timeline.sentences.length) this.currentTimer.textContent = this.totalTimer.textContent;
    }

    formatClock(seconds) {
        return [Math.floor(seconds / 60), seconds % 60].map(part => String(part).padStart(2, '0')).join(':');
    }
}
