class BilingualMerger {
    constructor() {
        this.wpm = 150; // words per minute
    }

    // Count words in a string
    countWords(text) {
        const trimmed = text.trim();
        if (!trimmed) return 0;
        // Treat "«...»" (with spaces) as a single token for word counting purposes.
        // Regex: match strict French quote pattern OR standard non-whitespace sequence.
        // Note: [^»] means any char except closing quote.
        const tokens = trimmed.match(/«[^»]+»|\S+/g) || [];
        return tokens.length;
    }

    // Estimate speaking duration in seconds for a given word count OR text content
    estimateDuration(input) {
        if (typeof input === 'number') {
            return (input / this.wpm) * 60;
        }

        let text = input || '';
        // Remove script separators and normalize spacing.
        text = text.replace(/[*]{3,}|[-]{3,}/g, ' ').replace(/\s+/g, ' ');

        // Trim spaces inside English quotation marks.
        text = text.replace(/"\s+([^"]*?)\s+"/g, '"$1"');

        const sentences = text.split(/(?<=[.!?])\s+/);

        let totalUnits = 0;

        for (const sentText of sentences) {
            const trimmed = sentText.trim();
            if (!trimmed) continue;

            const words = trimmed.match(/«[^»]+»|\S+/g) || [];

            // Base units for words
            totalUnits += words.length;

            // Mid-sentence pauses (1 unit)
            for (const word of words) {
                if (',;:'.includes(word.slice(-1))) {
                    totalUnits += 1;
                }
                // Slide header pause (treat # as hard punctuation/double pause)
                if (word === '#') {
                    totalUnits += 2;
                }
            }

            // End-sentence pause (2 units)
            // Check the last character of the full sentence text
            const lastChar = trimmed.slice(-1);
            if ('.!?'.includes(lastChar)) {
                totalUnits += 2;
            }
        }

        return (totalUnits / this.wpm) * 60;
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
            const { enWords, frWords } = this.mergeSpeech(english, french, startLang, blockTime);
            const gap = Math.abs(enWords - frWords);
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
        return this.parseParagraphs(text).map(text => ({
            text,
            words: this.countWords(text),
            seconds: this.estimateDuration(text)
        }));
    }

    mergeSpeech(english, french, startLang, blockTime) {
        const count = Math.max(english.length, french.length);
        const seconds = [...english, ...french].reduce((total, paragraph) => total + paragraph.seconds, 0);
        const average = seconds / (english.length + french.length) || 5;
        const maxStreak = Math.max(2, Math.floor(count / 2));
        const targetStreak = Math.min(maxStreak, Math.max(1, Math.round(blockTime / average)));
        const totals = { en: { words: 0, seconds: 0 }, fr: { words: 0, seconds: 0 } };
        const choices = [];
        let previous = null;
        let streak = 0;

        const gapWith = (lang, words) => totals.en.words - totals.fr.words + (lang === 'en' ? words : -words);
        function score(lang, paragraph) {
            if (!paragraph) return Infinity;
            const gap = Math.abs(gapWith(lang, paragraph.words));
            if (streak >= targetStreak) return gap + (previous === lang ? 1e6 : 0);
            return gap + (previous === lang ? 0 : (targetStreak - streak) * 2);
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
            streak = previous === lang ? streak + 1 : 1;
            previous = lang;
            choices.push({ paragraph, lang, alternate: pair[otherLang], otherLang });
        }

        const gapAfterSwap = choice =>
            Math.abs(gapWith(choice.otherLang, choice.alternate.words + choice.paragraph.words));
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

        const practiceSegments = choices.map(({ paragraph, lang }) => ({ text: paragraph.text, lang }));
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
                    const currentGap = Math.abs((enWordsUsed + (chosenLang === 'en' ? chosenSlide.words : 0)) - (frWordsUsed + (chosenLang === 'fr' ? chosenSlide.words : 0)));
                    const altLang = chosenLang === 'en' ? 'fr' : 'en';
                    const altSlide = chosenLang === startLang ? otherSlide : startSlide;
                    const altGap = Math.abs((enWordsUsed + (altLang === 'en' ? altSlide.words : 0)) - (frWordsUsed + (altLang === 'fr' ? altSlide.words : 0)));
                    if (altGap < currentGap) {
                        chosenLang = altLang;
                        chosenSlide = altSlide;
                    }
                }

                const title = chosenSlide.title || `# Slide ${i + 1}`;
                slidesOut.push({ text: `${title}\n${chosenSlide.body}`.trim(), lang: chosenLang });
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

        const buildPlan = (cutsArr) => {
            const slidesOut = [];
            let enWords = 0;
            let frWords = 0;
            let enDur = 0;
            let frDur = 0;
            let lastEndLang = options.startLang;

            for (const meta of slidesMeta) {
                let startLang;
                if (options.mixedPattern === 'repeating') {
                    startLang = options.startLang;
                } else {
                    startLang = slidesOut.length === 0 ? options.startLang : lastEndLang;
                }
                const otherLang = other(startLang);
                const rawCut = Array.isArray(cutsArr) ? cutsArr[meta.index] : undefined;
                const cut = meta.totalParas <= 1
                    ? 1
                    : Math.max(1, Math.min(meta.totalParas - 1, rawCut ?? meta.defaultCut));

                const paraOrder = [];
                let slideEn = 0;
                let slideFr = 0;

                for (let idx = 0; idx < meta.totalParas; idx++) {
                    const plannedLang = idx < cut ? startLang : otherLang;
                    const primary = plannedLang === 'en' ? (meta.enParas[idx] || { text: '', words: 0 }) : (meta.frParas[idx] || { text: '', words: 0 });
                    const fallback = plannedLang === 'en' ? (meta.frParas[idx] || { text: '', words: 0 }) : (meta.enParas[idx] || { text: '', words: 0 });
                    const chosen = primary.text ? primary : fallback;
                    if (!chosen.text) continue;
                    const chosenLang = primary.text ? plannedLang : other(plannedLang);
                    paraOrder.push({ text: chosen.text, lang: chosenLang });
                    if (chosenLang === 'en') {
                        slideEn += chosen.words;
                        enDur += chosen.seconds;
                    } else {
                        slideFr += chosen.words;
                        frDur += chosen.seconds;
                    }
                }

                // Enforce bilingual content per slide by appending the missing language when possible.
                const langsUsed = new Set(paraOrder.map(p => p.lang));
                if (paraOrder.length > 0 && langsUsed.size === 1) {
                    const missingLang = langsUsed.has('en') ? 'fr' : 'en';
                    const missingPara = missingLang === 'en'
                        ? (meta.enParas[meta.totalParas - 1] || { text: '', words: 0 })
                        : (meta.frParas[meta.totalParas - 1] || { text: '', words: 0 });
                    if (missingPara.text) {
                        paraOrder.push({ text: missingPara.text, lang: missingLang });
                        if (missingLang === 'en') {
                            slideEn += missingPara.words;
                            enDur += missingPara.seconds;
                        } else {
                            slideFr += missingPara.words;
                            frDur += missingPara.seconds;
                        }
                    }
                }

                const endLang = paraOrder.length ? paraOrder[paraOrder.length - 1].lang : startLang;
                const startSlide = startLang === 'en' ? meta.enSlide : meta.frSlide;
                const otherSlide = startLang === 'en' ? meta.frSlide : meta.enSlide;
                const title = startSlide.title || otherSlide.title || meta.fallbackTitle;
                const titleLang = startSlide.title ? startLang : otherLang;
                const segments = [{ text: title, lang: titleLang }, ...paraOrder];
                slidesOut.push({ segments, text: segments.map(segment => segment.text).join('\n\n') });
                enWords += slideEn;
                frWords += slideFr;

                // Add title duration to the starting language of the slide
                // (Since we prepend the title, it effectively belongs to the slide context)
                if (startLang === 'en') {
                    enDur += meta.enTitleSeconds;
                } else {
                    frDur += meta.frTitleSeconds;
                }

                lastEndLang = endLang;
            }

            return { slidesOut, enWords, frWords, enDur, frDur };
        };

        let cuts = Array(totalSlides).fill(undefined);
        slidesMeta.forEach(meta => cuts[meta.index] = meta.defaultCut);

        let plan = buildPlan(cuts);
        let bestDelta = Math.abs(plan.enDur - plan.frDur);
        const maxIterations = Math.max(1, slidesMeta.length * 4);

        for (let iter = 0; iter < maxIterations; iter++) {
            let candidate = null;
            for (const meta of slidesMeta) {
                if (meta.totalParas <= 1) continue;
                const currentCut = cuts[meta.index];
                const optionsCuts = [];
                if (currentCut - 1 >= 1) optionsCuts.push(currentCut - 1);
                if (currentCut + 1 <= meta.totalParas - 1) optionsCuts.push(currentCut + 1);

                for (const newCut of optionsCuts) {
                    if (newCut === currentCut) continue;
                    const testCuts = [...cuts];
                    testCuts[meta.index] = newCut;
                    const testPlan = buildPlan(testCuts);
                    const testDelta = Math.abs(testPlan.enDur - testPlan.frDur);
                    if (!candidate || testDelta < candidate.delta) {
                        candidate = { cuts: testCuts, plan: testPlan, delta: testDelta };
                    }
                }
            }

            if (candidate && candidate.delta + 1e-6 < bestDelta) {
                cuts = candidate.cuts;
                plan = candidate.plan;
                bestDelta = candidate.delta;
            } else {
                break;
            }
        }

        return {
            text: plan.slidesOut.map(s => s.text).join('\n\n---\n\n'),
            practiceSegments: plan.slidesOut.flatMap(slide => slide.segments),
            enWords: plan.enWords,
            frWords: plan.frWords,
            enDur: plan.enDur,
            frDur: plan.frDur
        };
    }
}
// Practice Mode Controller
