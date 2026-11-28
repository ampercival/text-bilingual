document.addEventListener('DOMContentLoaded', () => {
    const byId = id => document.getElementById(id);
    const merger = new BilingualMerger();
    const practice = new PracticeController({
        savedSpeed: readPreference('text_bilingual_practice_speed'),
        saveSpeed: value => writePreference('text_bilingual_practice_speed', value)
    });
    const enInput = byId('english-text');
    const frInput = byId('french-text');
    const interval = byId('block-time');
    const preview = byId('output-preview');
    const outputSection = byId('output-section');
    const modeSummary = byId('mode-summary');
    const optimalResult = byId('optimal-result');
    const validation = byId('validation-message');
    const status = byId('status-message');
    const restoreDraftButton = byId('restore-draft-btn');
    const recoveryKey = 'text_bilingual_recovery_draft';
    const customDialog = byId('custom-script-modal');
    const customText = byId('custom-script-text');
    const customError = byId('custom-script-error');
    const expandButtons = Array.from(document.querySelectorAll('.expand-btn'));
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
    const radioGroups = {
        mode: 'mode',
        startLang: 'start-lang',
        slideMode: 'slide-mode',
        mixedPattern: 'mixed-pattern',
        durationMode: 'duration-mode'
    };
    const defaults = {
        mode: 'speech',
        startLang: 'en',
        slideMode: 'single',
        mixedPattern: 'alternating',
        durationMode: 'optimal',
        blockTime: 45
    };
    const radioInputs = Object.fromEntries(Object.entries(radioGroups).map(([key, name]) =>
        [key, Array.from(document.querySelectorAll(`input[name="${name}"]`))]));
    let language = readPreference('text_bilingual_language') === 'fr' ? 'fr' : 'en';
    let theme = readPreference('theme');
    let generated = null;
    let error = null;
    let exampleRequest = null;
    let expandedButton = null;
    let expandBackdrop = null;
    let statusTimer = null;
    const t = () => translations[language];

    let cleanDraft = draftSignature(readForm());
    let recoveryDraft = readRecoveryDraft();
    restoreDraftButton.hidden = !recoveryDraft;

    const sessions = new SessionManager({ readForm, loadForm, markFormSaved, announce });

    function readPreference(key) {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;
        }
    }

    function writePreference(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch {
            // The current tab can still use the preference.
        }
    }

    function readForm() {
        const settings = Object.fromEntries(Object.entries(radioInputs).map(([key, inputs]) =>
            [key, inputs.find(input => input.checked).value]));
        return {
            englishText: enInput.value,
            frenchText: frInput.value,
            ...settings,
            blockTime: Number(interval.value),
            isOutputVisible: Boolean(generated)
        };
    }

    function draftSignature({ isOutputVisible, ...draft }) {
        return JSON.stringify(draft);
    }

    function markFormSaved() {
        cleanDraft = draftSignature(readForm());
    }

    function readRecoveryDraft() {
        try {
            const draft = JSON.parse(readPreference(recoveryKey));
            return draft && typeof draft.englishText === 'string' && typeof draft.frenchText === 'string'
                ? draft : null;
        } catch {
            return null;
        }
    }

    function unsavedDraft() {
        const form = readForm();
        return (form.englishText || form.frenchText) && draftSignature(form) !== cleanDraft ? form : null;
    }

    function setRecoveryDraft(draft) {
        recoveryDraft = draft;
        writePreference(recoveryKey, JSON.stringify(draft));
        restoreDraftButton.hidden = !draft;
    }

    function protectDraft() {
        const draft = unsavedDraft();
        if (!draft) return true;
        if (recoveryDraft && draftSignature(draft) !== draftSignature(recoveryDraft) &&
            !window.confirm(t().replaceRecoveryDraft)) return false;
        setRecoveryDraft(draft);
        return true;
    }

    function loadForm(data) {
        if (!protectDraft()) return false;
        restoreForm(data);
        markFormSaved();
        return true;
    }

    function restoreForm(data) {
        cancelExample();
        enInput.value = typeof data.englishText === 'string' ? data.englishText : '';
        frInput.value = typeof data.frenchText === 'string' ? data.frenchText : '';
        for (const [key, inputs] of Object.entries(radioInputs)) {
            const radio = inputs.find(input => input.value === data[key])
                ?? inputs.find(input => input.value === defaults[key]);
            radio.checked = true;
        }
        const savedInterval = Number(data.blockTime);
        interval.value = savedInterval > 0 ? savedInterval : defaults.blockTime;
        formChanged();
        if (data.isOutputVisible === true) generate(false);
    }

    function announce(message) {
        clearTimeout(statusTimer);
        status.textContent = message;
        statusTimer = setTimeout(() => { status.textContent = ''; }, 4000);
    }

    function formatTime(seconds) {
        const rounded = Math.ceil(seconds);
        const minutes = Math.floor(rounded / 60);
        const rest = `${rounded % 60} ${t().secAbbr}`;
        return minutes ? `${minutes} ${t().minAbbr} ${rest}` : rest;
    }

    function renderInputStats() {
        for (const [input, id] of [[enInput, 'en-count'], [frInput, 'fr-count']]) {
            const words = merger.countWords(input.value);
            byId(id).textContent = `${words} ${t().words} (~${formatTime(merger.estimateDuration(input.value))})`;
        }
    }

    function renderSettings() {
        const { mode, slideMode, durationMode, blockTime } = readForm();
        const presentation = mode === 'presentation';
        byId('input-guide').textContent = presentation ? t().inputPresentation : t().inputSpeech;
        byId('presentation-settings').style.display = presentation ? 'flex' : 'none';
        byId('mixed-pattern-settings').style.display = presentation && slideMode === 'mixed' ? 'flex' : 'none';
        byId('time-setting').style.display = presentation ? 'none' : 'flex';
        byId('optimal-controls').style.display = !presentation && durationMode === 'optimal' ? 'block' : 'none';
        byId('manual-controls').style.display = !presentation && durationMode === 'manual' ? 'flex' : 'none';
        byId('block-time-display').textContent = `${blockTime} ${t().secAbbr}`;
    }

    function renderValidation() {
        const message = error && t()[error.key];
        validation.textContent = typeof message === 'function' ? message(...error.args) : message ?? '';
    }

    function showError(key, ...args) {
        error = { key, args };
        renderValidation();
    }

    function renderOutput() {
        outputSection.style.display = generated ? 'block' : 'none';
        modeSummary.hidden = !generated;
        preview.textContent = generated?.result.text ?? '';
        const optimal = generated?.optimal;
        optimalResult.textContent = optimal
            ? t().optimalResult(optimal.avgWords, optimal.minTime, optimal.maxTime, optimal.bestTime)
            : '';
        if (!generated) {
            modeSummary.textContent = '';
            byId('result-stats').replaceChildren();
            return;
        }
        const { form, result, blockTime } = generated;
        byId('step-output-main-title').textContent = form.mode === 'presentation' ? t().outputPresentation : t().outputTitle;
        const start = form.startLang.toUpperCase();
        modeSummary.textContent = form.mode === 'presentation'
            ? t().modeSummaryPresentation(start, t()[form.slideMode])
            : t().modeSummarySpeech(start, blockTime, Boolean(optimal));

        const { enWords, frWords, enDur, frDur } = result;
        const rows = [
            [t().statsEnglish, enWords, enDur],
            [t().statsFrench, frWords, frDur],
            [t().statsTotal, enWords + frWords, enDur + frDur]
        ];
        byId('result-stats').replaceChildren(...rows.map(([label, words, seconds]) => {
            const row = document.createElement('div');
            const heading = document.createElement('strong');
            heading.textContent = `${label}:`;
            row.append(heading, ` ${words} ${t().words} (~${formatTime(seconds)})`);
            return row;
        }));
    }

    function formChanged() {
        cancelExample();
        error = null;
        if (generated) {
            generated = null;
            renderOutput();
        }
        renderValidation();
        renderInputStats();
        renderSettings();
    }

    function generate(scroll = true) {
        const form = readForm();
        const { englishText: en, frenchText: fr, startLang, mode } = form;
        if (!en.trim() || !fr.trim()) return showError('validationMissing');

        let result;
        let optimal;
        let blockTime = form.blockTime;
        if (mode === 'presentation') {
            const enSlides = merger.parseSlides(en);
            const frSlides = merger.parseSlides(fr);
            if (!enSlides.length && !frSlides.length) return showError('validationNoSlides');
            if (!enSlides.length) return showError('validationNoEnSlides');
            if (!frSlides.length) return showError('validationNoFrSlides');
            const enHasPreamble = !en.trimStart().startsWith('#');
            const frHasPreamble = !fr.trimStart().startsWith('#');
            if (enHasPreamble || frHasPreamble) {
                return showError('validationSlidePreamble', enHasPreamble, frHasPreamble);
            }
            if (enSlides.length !== frSlides.length) {
                return showError('validationSlides', enSlides.length, frSlides.length);
            }
            for (const [index, slide] of enSlides.entries()) {
                const left = slide.paragraphs.length;
                const right = frSlides[index].paragraphs.length;
                if (left !== right) return showError('validationSlideParagraphs', index + 1, left, right);
            }
            result = merger.mergePresentation(en, fr, form);
        } else {
            const enCount = merger.parseParagraphs(en).length;
            const frCount = merger.parseParagraphs(fr).length;
            if (enCount !== frCount) return showError('validationParagraphs', enCount, frCount);
            if (enCount < 2) return showError('validationSpeechNeedsTwo');
            if (form.durationMode === 'optimal') {
                optimal = merger.calculateOptimal(en, fr, startLang);
                blockTime = optimal.bestTime;
            }
            result = merger.merge(en, fr, { startLang, blockTime });
        }
        error = null;
        status.textContent = '';
        generated = { form, result, blockTime, optimal };
        renderValidation();
        renderOutput();
        if (scroll) {
            byId('step-output-main-title').focus({ preventScroll: true });
            outputSection.scrollIntoView({ block: 'start' });
        }
    }

    function cancelExample() {
        exampleRequest?.abort();
        exampleRequest = null;
    }

    async function loadExample(mode) {
        cancelExample();
        const request = new AbortController();
        exampleRequest = request;
        const type = mode === 'speech' ? 'Speech' : 'Presentation';
        try {
            const [en, fr] = await Promise.all(['EN', 'FR'].map(async lang => {
                const response = await fetch(`examples/${lang}-${type}.txt`, { signal: request.signal });
                if (!response.ok) throw new Error('Example unavailable');
                return (await response.text()).trim();
            }));
            if (exampleRequest !== request) return;
            if (!protectDraft()) return;
            enInput.value = en;
            frInput.value = fr;
            radioInputs.mode.find(input => input.value === mode).checked = true;
            formChanged();
            markFormSaved();
            announce(mode === 'speech' ? t().exampleLoadedSpeech : t().exampleLoadedPresentation);
        } catch {
            if (exampleRequest === request) showError('exampleLoadError');
        } finally {
            if (exampleRequest === request) exampleRequest = null;
        }
    }

    function formatInput(text, mode) {
        const normalized = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trimEnd();
        if (mode !== 'presentation') return normalized;
        return normalized.replace(/^([ \t]*)(Slide|Diapositive|Diapo)([ \t]+\d+)/gim, '$1# $2$3')
            .replace(/(^[ \t]*#[^\n]+)\n(?!\n|$)/gm, '$1\n\n');
    }

    function setTheme() {
        const dark = theme === 'dark' || (theme !== 'light' && systemTheme.matches);
        document.documentElement.dataset.theme = dark ? 'dark' : 'light';
        byId('theme-icon').textContent = dark ? '☀' : '☾';
        byId('theme-toggle').setAttribute('aria-pressed', String(dark));
    }

    function updateExpandLabels() {
        expandButtons.forEach((button, index) => {
            button.setAttribute('aria-expanded', String(button === expandedButton));
            button.setAttribute('aria-label', button === expandedButton ? t().expandClose : [t().expandEn, t().expandFr][index]);
            button.textContent = button === expandedButton ? '×' : '⤢';
        });
    }

    function closeExpanded() {
        if (!expandedButton) return;
        const button = expandedButton;
        button.closest('.textarea-wrapper').classList.remove('expanded');
        expandBackdrop.remove();
        expandedButton = null;
        expandBackdrop = null;
        updateExpandLabels();
        button.focus();
    }

    function applyTranslations() {
        const copy = t();
        document.documentElement.lang = language;
        document.title = copy.appTitle;
        const labels = {
            'app-title': 'appTitle', 'app-subtitle': 'subtitle', 'desc-title': 'descTitle',
            'step-input-title': 'stepInputTitle', 'format-title': 'formatTitle',
            'label-english': 'englishLabel', 'label-french': 'frenchLabel',
            'load-speech-example': 'loadSpeech', 'load-presentation-example': 'loadPresentation',
            'reset-btn': 'reset', 'format-text-label': 'formatButton',
            'step-settings-title': 'stepSettingsTitle', 'label-mode-text': 'mode',
            'label-mode-speech': 'speech', 'label-mode-presentation': 'presentation',
            'label-starting-lang': 'startingLanguage', 'label-start-en': 'english', 'label-start-fr': 'french',
            'label-slide-mode': 'slideMode', 'label-slide-single': 'single', 'label-slide-mixed': 'mixed',
            'label-mixed-pattern': 'mixedModePattern', 'label-pattern-alternating': 'alternating',
            'label-pattern-repeating': 'repeating', 'label-block-time': 'blockTime', 'block-time-hint': 'blockHint',
            'label-duration-optimal': 'durationOptimal', 'label-duration-manual': 'durationManual',
            'generate-btn': 'generate', 'step-output-main-title': 'outputTitle', 'copy-btn': 'copy',
            'download-btn': 'download', 'practice-btn': 'liveMode',
            'footer-license-text': 'footerLicensePrefix', 'footer-source-text': 'footerSourcePrefix',
            'license-link': 'footerLicenseLink', 'source-link': 'footerSourceLink', 'support-link': 'support',
            'footer-rights': 'footerRights', 'practice-title': 'practiceTitle', 'practice-speed-label': 'practiceSpeed',
            'btn-play-label': 'practicePlay', 'btn-pause-label': 'practicePause', 'btn-reset-label': 'practiceReset',
            'practice-prev-btn': 'practicePrevious', 'practice-next-btn': 'practiceNext',
            'compact-practice-settings': 'practiceSettings',
            'stat-current-label': 'practiceCurrent', 'stat-remaining-label': 'practiceRemaining',
            'stat-total-label': 'practiceTotal', 'label-countdown': 'countdownLabel', 'label-pause-slide': 'pauseSlideLabel',
            'save-session-btn': 'sessionSave', 'load-session-btn': 'sessionLoad',
            'restore-draft-btn': 'restoreDraft',
            'save-session-title': 'sessionSave', 'load-session-title': 'sessionLoad',
            'session-name-label': 'sessionName', 'cancel-save-btn': 'sessionCancel', 'confirm-save-btn': 'sessionSave',
            'open-custom-script': 'customOpen', 'custom-script-title': 'customTitle', 'custom-script-label': 'customLabel',
            'custom-script-help': 'customHelp', 'start-custom-script': 'customStart',
            'custom-language-label': 'customLanguage', 'custom-language-auto': 'customLanguageAuto',
            'custom-language-en': 'english', 'custom-language-fr': 'french',
            'edit-custom-script': 'customEdit',
            'choose-pace-btn': 'paceTitle', 'pace-title': 'paceTitle', 'pace-help': 'paceHelp',
            'quick-pace-label': 'quickPaceLabel', 'quick-pace-careful': 'quickPaceCareful',
            'quick-pace-general': 'quickPaceGeneral', 'quick-pace-brisk': 'quickPaceBrisk',
            'pace-careful-context': 'paceCarefulContext', 'pace-general-context': 'paceGeneralContext',
            'pace-brisk-context': 'paceBriskContext',
            'pace-instructions': 'paceInstructions', 'pace-apply-btn': 'paceApply'
        };
        for (const [id, key] of Object.entries(labels)) byId(id).textContent = copy[key];

        const help = {
            'desc-content': 'descContent', 'format-general': 'formatGeneral',
            'format-speech': 'formatSpeech', 'format-presentation': 'formatPresentation'
        };
        for (const [id, key] of Object.entries(help)) byId(id).innerHTML = copy[key];

        const attributes = {
            placeholder: {
                'english-text': 'englishPlaceholder', 'french-text': 'frenchPlaceholder',
                'session-name-input': 'sessionPlaceholder'
            },
            'aria-label': {
                'theme-toggle': 'themeToggleAriaLabel', 'lang-toggle': 'langToggleAriaLabel',
                'font-decrease-btn': 'practiceDecreaseFont', 'font-increase-btn': 'practiceIncreaseFont',
                'close-practice-btn': 'practiceClose', 'close-save-btn': 'sessionCloseSave',
                'close-load-btn': 'sessionCloseLoad', 'block-time': 'blockTime',
                'close-custom-script': 'customClose', 'close-pace-btn': 'paceClose'
            },
            'data-tooltip': {
                'slide-tooltip': 'slideTip', 'pattern-tooltip': 'mixedModePatternTooltip',
                'duration-tooltip': 'durationTooltip', 'optimal-bands-tooltip': 'optimalBandsTooltip',
                'format-tooltip': 'formatTooltip'
            }
        };
        for (const [attribute, elements] of Object.entries(attributes)) {
            for (const [id, key] of Object.entries(elements)) byId(id).setAttribute(attribute, copy[key]);
        }
        byId('lang-toggle').textContent = language === 'en' ? 'FR' : 'EN';
        const paceChoices = { careful: copy.paceCareful, general: copy.paceGeneral, brisk: copy.paceBrisk };
        for (const [name, speed] of Object.entries(practicePaces)) {
            const rate = `${speed} ${copy.wpmUnit}`;
            byId(`pace-${name}-title`).textContent = `${paceChoices[name]} · ${rate}`;
            byId(`quick-pace-${name}-rate`).textContent = rate;
        }
        practice.setTranslations(copy);
        sessions.setTranslations(copy, language === 'fr' ? 'fr-CA' : 'en-CA');
        updateExpandLabels();
        renderValidation();
        renderInputStats();
        renderSettings();
        renderOutput();
    }

    for (const input of [enInput, frInput, interval]) input.addEventListener('input', formChanged);
    for (const input of [enInput, frInput]) {
        input.addEventListener('keydown', event => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                closeExpanded();
                generate();
            }
        });
    }
    for (const input of Object.values(radioInputs).flat()) input.addEventListener('change', formChanged);
    byId('generate-btn').addEventListener('click', () => generate());
    byId('reset-btn').addEventListener('click', () => {
        if (loadForm(defaults)) enInput.focus();
    });
    restoreDraftButton.addEventListener('click', () => {
        if (!recoveryDraft) return;
        const draft = recoveryDraft;
        setRecoveryDraft(unsavedDraft());
        restoreForm(draft);
        enInput.focus();
        announce(t().draftRestored);
    });
    window.addEventListener('storage', event => {
        if (event.key !== recoveryKey && event.key !== null) return;
        recoveryDraft = readRecoveryDraft();
        restoreDraftButton.hidden = !recoveryDraft;
    });
    byId('load-speech-example').addEventListener('click', () => loadExample('speech'));
    byId('load-presentation-example').addEventListener('click', () => loadExample('presentation'));
    byId('format-text-btn').addEventListener('click', () => {
        const { mode } = readForm();
        enInput.value = formatInput(enInput.value, mode);
        frInput.value = formatInput(frInput.value, mode);
        formChanged();
        announce(t().textFormatted);
    });
    byId('lang-toggle').addEventListener('click', () => {
        language = language === 'en' ? 'fr' : 'en';
        writePreference('text_bilingual_language', language);
        status.textContent = '';
        applyTranslations();
    });
    byId('theme-toggle').addEventListener('click', () => {
        theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        writePreference('theme', theme);
        setTheme();
    });
    systemTheme.addEventListener('change', setTheme);

    byId('copy-btn').addEventListener('click', async () => {
        if (!generated) return;
        try {
            await navigator.clipboard.writeText(generated.result.text);
            announce(t().copySuccess);
        } catch {
            const range = document.createRange();
            range.selectNodeContents(preview);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            announce(t().copyError);
        }
    });
    byId('download-btn').addEventListener('click', () => {
        if (!generated) return;
        const blob = new Blob([generated.result.text], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = generated.form.mode === 'speech' ? 'bilingual_speech.md' : 'bilingual_presentation.md';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    byId('practice-btn').addEventListener('click', () => {
        if (generated) {
            const { text, practiceSegments } = generated.result;
            practice.openScript(text, { generated: true, segments: practiceSegments });
        }
    });
    byId('open-custom-script').addEventListener('click', () => {
        customError.textContent = '';
        customDialog.showModal();
    });
    byId('edit-custom-script').addEventListener('click', () => {
        byId('practice-modal').close();
        byId('open-custom-script').click();
    });
    byId('close-custom-script').addEventListener('click', () => customDialog.close());
    customText.addEventListener('input', () => { customError.textContent = ''; });
    byId('custom-script-form').addEventListener('submit', event => {
        event.preventDefault();
        const text = customText.value.trim();
        if (!text) {
            customError.textContent = t().customRequired;
            customText.focus();
            return;
        }
        customDialog.close();
        practice.openScript(text, { lang: byId('custom-script-language').value });
    });

    for (const button of expandButtons) {
        button.addEventListener('click', () => {
            if (button === expandedButton) return closeExpanded();
            closeExpanded();
            expandedButton = button;
            expandBackdrop = document.createElement('div');
            expandBackdrop.className = 'textarea-overlay';
            expandBackdrop.addEventListener('click', closeExpanded);
            document.body.append(expandBackdrop);
            const wrapper = button.closest('.textarea-wrapper');
            wrapper.classList.add('expanded');
            updateExpandLabels();
            wrapper.querySelector('textarea').focus();
        });
    }
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && expandedButton) closeExpanded();
    });

    byId('year').textContent = new Date().getFullYear();
    setTheme();
    applyTranslations();
});
