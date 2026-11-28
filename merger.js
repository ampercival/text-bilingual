class BilingualMerger {
    constructor() {
        this.wpm = 135; // words per minute
    }

    countWords(text) {
        return spokenMetrics(text, this.wpm).words;
    }

    estimateDuration(input) {
        return typeof input === 'number' ? input * 60 / this.wpm : spokenMetrics(input, this.wpm).seconds;
    }

    calculateOptimal(englishText, frenchText, startLang) {
        const avgMinutes = (this.estimateDuration(englishText) + this.estimateDuration(frenchText)) / 120;
        const avgWords = Math.round((this.countWords(englishText) + this.countWords(frenchText)) / 2);
        const [minTime, maxTime] = avgMinutes > 20 ? [60, 120]
            : avgMinutes > 10 ? [45, 90]
            : avgMinutes > 5 ? [30, 60]
            : [15, 30];
        const midpoint = Math.round((minTime + maxTime) / 2);
        let bestTime = midpoint;
        let bestGap = Infinity;
        const english = this.paragraphMetrics(englishText);
        const french = this.paragraphMetrics(frenchText);
        for (let blockTime = minTime; blockTime <= maxTime; blockTime += 5) {
            const { enDur, frDur } = this.mergeSpeech(english, french, startLang, blockTime);
            const gap = Math.abs(enDur - frDur);
            if (gap < bestGap || (gap === bestGap &&
                Math.abs(blockTime - midpoint) < Math.abs(bestTime - midpoint))) {
                bestGap = gap;
                bestTime = blockTime;
            }
        }
        return { avgWords, minTime, maxTime, bestTime };
    }

    // Normalize line endings before splitting on blank lines.
    parseParagraphs(text) {
        const normalized = text.replace(/\r\n?/g, '\n');
        return normalized
            .split(/\n\s*\n+/)
            .map(p => p.trim())
            .filter(p => p.length > 0);
    }

    // Split slide notes by headings starting with "#"
    parseSlides(text) {
        const lines = text.split(/\r\n?|\n/);
        const slides = [];
        let current = null;
        for (const line of lines) {
            if (/^\s*#/.test(line)) {
                if (current) {
                    slides.push({
                        title: current.title,
                        body: current.bodyLines.join('\n').trim()
                    });
                }
                current = { title: line.trim(), bodyLines: [] };
            } else if (current) {
                current.bodyLines.push(line);
            }
        }
        if (current) {
            slides.push({
                title: current.title,
                body: current.bodyLines.join('\n').trim()
            });
        }
        return slides.map(s => {
            const paragraphs = this.parseParagraphs(s.body);
            const words = paragraphs.reduce((sum, p) => sum + this.countWords(p), 0);
            return {
                ...s,
                body: s.body.trim(),
                paragraphs,
                words
            };
        });
    }

    // Keep the first paragraph in the requested language. Each subsequent pair
    // contributes one paragraph, balancing the word counts across both languages.
    merge(englishText, frenchText, { startLang = 'en', blockTime = 45 } = {}) {
        return this.mergeSpeech(this.paragraphMetrics(englishText), this.paragraphMetrics(frenchText), startLang, blockTime);
    }

    paragraphMetrics(text) {
        return this.parseParagraphs(text).map(text => ({ text, ...spokenMetrics(text, this.wpm) }));
    }

    mergeSpeech(english, french, startLang, blockTime) {
        const count = Math.max(english.length, french.length);
        const totals = { en: { words: 0, seconds: 0 }, fr: { words: 0, seconds: 0 } };
        const choices = [];
        let previous = null;
        let streakSeconds = 0;

        const gapWith = (lang, seconds) => totals.en.seconds - totals.fr.seconds + (lang === 'en' ? seconds : -seconds);
        function score(lang, paragraph) {
            if (!paragraph) return Infinity;
            const gap = Math.abs(gapWith(lang, paragraph.seconds));
            if (!previous) return gap;
            if (previous === lang) return gap + Math.max(0, streakSeconds + paragraph.seconds - blockTime) * 2;
            return gap + Math.max(0, blockTime - streakSeconds) * 0.35;
        }

        for (let index = 0; index < count; index++) {
            const pair = { en: english[index], fr: french[index] };
            const enScore = score('en', pair.en);
            const frScore = score('fr', pair.fr);
            const preferred = totals.en.words === totals.fr.words ? startLang
                : totals.en.words < totals.fr.words ? 'en' : 'fr';
            const lang = index === 0 && pair[startLang] ? startLang
                : enScore === frScore ? preferred
                : enScore < frScore ? 'en' : 'fr';
            const otherLang = lang === 'en' ? 'fr' : 'en';
            const paragraph = pair[lang];
            totals[lang].words += paragraph.words;
            totals[lang].seconds += paragraph.seconds;
            streakSeconds = (previous === lang ? streakSeconds : 0) + paragraph.seconds;
            previous = lang;
            choices.push({ paragraph, lang, alternate: pair[otherLang], otherLang });
        }

        const gapAfterSwap = choice =>
            Math.abs(gapWith(choice.otherLang, choice.alternate.seconds + choice.paragraph.seconds));
        let swap = null;
        if (choices.length > 1 && (!totals.en.words || !totals.fr.words)) {
            // Keep the requested opening and choose the least unbalanced way to include both languages.
            for (const choice of choices.slice(1)) {
                if (choice.alternate && (!swap || gapAfterSwap(choice) < gapAfterSwap(swap))) swap = choice;
            }
        } else if (choices.length > 1) {
            const last = choices.at(-1);
            if (last.alternate && totals[last.lang].words > last.paragraph.words &&
                gapAfterSwap(last) < Math.abs(gapWith(last.lang, 0))) swap = last;
        }
        if (swap) {
            const { paragraph, lang, alternate, otherLang } = swap;
            totals[lang].words -= paragraph.words;
            totals[lang].seconds -= paragraph.seconds;
            totals[otherLang].words += alternate.words;
            totals[otherLang].seconds += alternate.seconds;
            swap.paragraph = alternate;
            swap.lang = otherLang;
        }

        const practiceSegments = choices.map(({ paragraph, lang }, pair) => ({ text: paragraph.text, lang, pair }));
        return {
            text: practiceSegments.map(segment => segment.text).join('\n\n***\n\n'),
            practiceSegments,
            enWords: totals.en.words,
            frWords: totals.fr.words,
            enDur: totals.en.seconds,
            frDur: totals.fr.seconds
        };
    }

    // Presentation mode: build slides instead of a flowing speech.
    // slideMode: "single" (entire slide in one language) or "mixed" (half one language, half the other).
    // mixedPattern: "alternating" (default) or "repeating".
    mergePresentation(englishText, frenchText, options) {
        const enSlides = this.parseSlides(englishText);
        const frSlides = this.parseSlides(frenchText);
        const totalSlides = Math.max(enSlides.length, frSlides.length);
        const other = (lang) => lang === 'en' ? 'fr' : 'en';

        if (options.slideMode === 'single') {
            let enWordsUsed = 0;
            let frWordsUsed = 0;
            let enDur = 0;
            let frDur = 0;
            const slidesOut = [];
            for (let i = 0; i < totalSlides; i++) {
                const enSlide = enSlides[i] || { title: `# Slide ${i + 1}`, body: '', paragraphs: [], words: 0 };
                const frSlide = frSlides[i] || { title: `# Slide ${i + 1}`, body: '', paragraphs: [], words: 0 };
                const startLang = i % 2 === 0 ? options.startLang : other(options.startLang);
                const otherLang = other(startLang);
                const startSlide = startLang === 'en' ? enSlide : frSlide;
                const otherSlide = startLang === 'en' ? frSlide : enSlide;
                let chosenLang = startSlide.words > 0 || !otherSlide.words ? startLang : otherLang;
                let chosenSlide = chosenLang === startLang ? startSlide : otherSlide;

                // On the final slide, allow swapping to improve the overall balance.
                if (i > 0 && i === totalSlides - 1 && otherSlide.words > 0) {
                    const projectedGap = (lang, slide) => Math.abs(enDur - frDur +
                        (lang === 'en' ? 1 : -1) * this.estimateDuration(`${slide.title}\n${slide.body}`));
                    const currentGap = projectedGap(chosenLang, chosenSlide);
                    const altLang = chosenLang === 'en' ? 'fr' : 'en';
                    const altSlide = chosenLang === startLang ? otherSlide : startSlide;
                    const altGap = projectedGap(altLang, altSlide);
                    if (altGap < currentGap) {
                        chosenLang = altLang;
                        chosenSlide = altSlide;
                    }
                }

                const title = chosenSlide.title || `# Slide ${i + 1}`;
                slidesOut.push({ text: `${title}\n${chosenSlide.body}`.trim(), lang: chosenLang, slide: i });
                if (chosenLang === 'en') {
                    enWordsUsed += chosenSlide.words;
                    // Only calculate duration ONCE using the full text (Title + Body)
                    enDur += this.estimateDuration(`${title}\n${chosenSlide.body}`);
                } else {
                    frWordsUsed += chosenSlide.words;
                    frDur += this.estimateDuration(`${title}\n${chosenSlide.body}`);
                }
            }

            return {
                text: slidesOut.map(s => s.text).join('\n\n---\n\n'),
                practiceSegments: slidesOut,
                enWords: enWordsUsed,
                frWords: frWordsUsed,
                enDur,
                frDur
            };
        }

        // Mixed mode: start with a 50/50 split, then iteratively slide boundaries to minimize the EN/FR duration gap.
        const slidesMeta = [];
        for (let i = 0; i < totalSlides; i++) {
            const enSlide = enSlides[i] || { title: `# Slide ${i + 1}`, body: '', paragraphs: [], words: 0 };
            const frSlide = frSlides[i] || { title: `# Slide ${i + 1}`, body: '', paragraphs: [], words: 0 };
            const totalParas = Math.max(enSlide.paragraphs.length, frSlide.paragraphs.length);
            slidesMeta.push({
                index: i,
                enSlide,
                frSlide,
                enParas: this.paragraphMetrics(enSlide.body),
                frParas: this.paragraphMetrics(frSlide.body),
                enTitleSeconds: this.estimateDuration(enSlide.title),
                frTitleSeconds: this.estimateDuration(frSlide.title),
                totalParas,
                defaultCut: totalParas <= 1 ? 1 : Math.ceil(totalParas / 2),
                fallbackTitle: `# Slide ${i + 1}`
            });
        }

        const plannedSlides = slidesMeta.map(() => new Map());
        function evaluateSlide(meta, startLang, cut) {
            const key = startLang + ':' + cut;
            const cache = plannedSlides[meta.index];
            if (cache.has(key)) return cache.get(key);

            const otherLang = other(startLang);
            const paragraphs = { en: meta.enParas, fr: meta.frParas };
            const startSlide = startLang === 'en' ? meta.enSlide : meta.frSlide;
            const otherSlide = startLang === 'en' ? meta.frSlide : meta.enSlide;
            const title = startSlide.title || otherSlide.title || meta.fallbackTitle;
            const titleLang = startSlide.title ? startLang : otherLang;
            const segments = [{ text: title, lang: titleLang, slide: meta.index }];
            const words = { en: 0, fr: 0 };
            const seconds = { en: 0, fr: 0 };
            seconds[titleLang] = titleLang === 'en' ? meta.enTitleSeconds : meta.frTitleSeconds;
            let endLang = startLang;

            function append(lang, pair) {
                const paragraph = paragraphs[lang][pair];
                if (!paragraph) return false;
                segments.push({ text: paragraph.text, lang, slide: meta.index, pair });
                words[lang] += paragraph.words;
                seconds[lang] += paragraph.seconds;
                endLang = lang;
                return true;
            }

            for (let pair = 0; pair < meta.totalParas; pair++) {
                const lang = pair < cut ? startLang : otherLang;
                if (!append(lang, pair)) append(other(lang), pair);
            }
            if (segments.length > 1) {
                const bodyLanguages = new Set(segments.slice(1).map(segment => segment.lang));
                if (bodyLanguages.size === 1) append(other(endLang), meta.totalParas - 1);
            }
            const result = { segments, words, seconds, endLang };
            cache.set(key, result);
            return result;
        }

        const cuts = slidesMeta.map(meta => Math.min(Math.max(1, meta.totalParas - 1), meta.defaultCut));
        const repeating = options.mixedPattern === 'repeating';
        const buildPlan = (overrideIndex = -1, overrideCut = 0, collect = false) => {
            let start = options.startLang;
            const plan = { enWords: 0, frWords: 0, enDur: 0, frDur: 0, slidesOut: [] };
            for (const meta of slidesMeta) {
                const cut = meta.index === overrideIndex ? overrideCut : cuts[meta.index];
                const slide = evaluateSlide(meta, start, cut);
                plan.enDur += slide.seconds.en;
                plan.frDur += slide.seconds.fr;
                if (collect) {
                    plan.enWords += slide.words.en;
                    plan.frWords += slide.words.fr;
                    plan.slidesOut.push(slide);
                }
                if (!repeating) start = slide.endLang;
            }
            return plan;
        };
        const gap = plan => Math.abs(plan.enDur - plan.frDur);
        let bestDelta = gap(buildPlan());
        const maxIterations = slidesMeta.length * 4;
        for (let iter = 0; iter < maxIterations && bestDelta > 1e-6; iter++) {
            let candidate = null;
            for (const meta of slidesMeta) {
                const cut = cuts[meta.index];
                for (const next of [cut - 1, cut + 1]) {
                    if (next < 1 || next >= meta.totalParas) continue;
                    const delta = gap(buildPlan(meta.index, next));
                    if (delta + 1e-6 < (candidate?.delta ?? bestDelta)) {
                        candidate = { index: meta.index, cut: next, delta };
                    }
                }
            }
            if (!candidate) break;
            cuts[candidate.index] = candidate.cut;
            bestDelta = candidate.delta;
        }

        const plan = buildPlan(-1, 0, true);
        return {
            text: plan.slidesOut.map(slide => slide.segments.map(segment => segment.text).join('\n\n')).join('\n\n---\n\n'),
            practiceSegments: plan.slidesOut.flatMap(slide => slide.segments),
            enWords: plan.enWords,
            frWords: plan.frWords,
            enDur: plan.enDur,
            frDur: plan.frDur
        };

    }
}
// Practice Mode Controller
