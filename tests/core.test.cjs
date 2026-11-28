const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const context = vm.createContext({});
for (const file of ['merger.js', 'practice.js', 'alignment.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}
const merger = vm.runInContext('new BilingualMerger()', context);
const { playbackTimeline, readingWeight, readingWords, syllableEstimate, spokenMetrics, timelineSummary } = context;
const readExample = (language, mode) =>
    fs.readFileSync(path.join(root, 'examples', `${language}-${mode}.txt`), 'utf8');

test('speech balancing replaces the last paragraph and updates its duration', () => {
    const result = merger.merge('First.\n\nLast.', 'Premier.\n\nLe dernier.', { startLang: 'en', blockTime: 45 });
    assert.equal(result.text, 'First.\n\n***\n\nLe dernier.');
    assert.equal(result.enWords, 1);
    assert.equal(result.frWords, 2);
    assert.equal(result.enDur, merger.estimateDuration('First.'));
    assert.equal(result.frDur, merger.estimateDuration('Le dernier.'));
    assert.equal(JSON.stringify(result.practiceSegments),
        JSON.stringify([{ text: 'First.', lang: 'en', pair: 0 }, { text: 'Le dernier.', lang: 'fr', pair: 1 }]));
});

test('speech fixtures keep one paragraph per pair and honor both starting languages', () => {
    const english = readExample('EN', 'Speech');
    const french = readExample('FR', 'Speech');
    for (const startLang of ['en', 'fr']) {
        const { bestTime } = merger.calculateOptimal(english, french, startLang);
        for (const blockTime of [20, bestTime, 120]) {
            const result = merger.merge(english, french, { startLang, blockTime });
            const output = result.text.split('\n\n***\n\n');
            const left = merger.parseParagraphs(english);
            const right = merger.parseParagraphs(french);
            assert.equal(output.length, left.length);
            assert.equal(output[0], startLang === 'en' ? left[0] : right[0]);
            assert.ok(output.every((paragraph, index) => paragraph === left[index] || paragraph === right[index]));
        }
    }
});

test('uneven paragraph pairs still produce both languages in speech mode', () => {
    const short = ['Good morning.', 'Thank you.', 'Welcome.'];
    const long = [
        'Bonjour à toutes et à tous et merci d’avoir accepté notre invitation ce matin.',
        'Je vous remercie sincèrement de votre présence et de votre attention tout au long de cette présentation.',
        'Nous sommes ravis de vous accueillir à cette rencontre et espérons que vous apprécierez le programme.'
    ];
    for (const count of [2, 3]) {
        const brief = short.slice(0, count).join('\n\n');
        const extended = long.slice(0, count).join('\n\n');
        for (const startLang of ['en', 'fr']) {
            const [en, fr] = startLang === 'en' ? [brief, extended] : [extended, brief];
            const optimal = merger.calculateOptimal(en, fr, startLang).bestTime;
            for (const blockTime of [45, optimal]) {
                const result = merger.merge(en, fr, { startLang, blockTime });
                assert.ok(result.enWords > 0 && result.frWords > 0);
                assert.equal(result.practiceSegments.length, count);
                assert.equal(result.practiceSegments[0].lang, startLang);
                assert.equal(result.practiceSegments[0].text, short[0]);
                for (const lang of ['en', 'fr']) {
                    const duration = result.practiceSegments.filter(segment => segment.lang === lang)
                        .reduce((sum, segment) => sum + merger.estimateDuration(segment.text), 0);
                    assert.ok(Math.abs(result[`${lang}Dur`] - duration) < 1e-10);
                }
            }
        }
    }
});

test('all presentation variants retain the fixture slides and requested opening language', () => {
    const english = readExample('EN', 'Presentation');
    const french = readExample('FR', 'Presentation');
    for (const startLang of ['en', 'fr']) {
        for (const [slideMode, mixedPattern] of [['single', 'alternating'], ['mixed', 'alternating'], ['mixed', 'repeating']]) {
            const result = merger.mergePresentation(english, french, { startLang, slideMode, mixedPattern });
            const slides = merger.parseSlides(result.text);
            const opening = merger.parseSlides(startLang === 'en' ? english : french)[0];
            assert.equal(slides.length, 5);
            assert.equal(slides[0].title, opening.title);
            assert.ok(slides[0].body.startsWith(opening.paragraphs[0]));
            assert.ok(result.enWords > 0 && result.frWords > 0);
            const { sentences } = playbackTimeline(result.text, { generated: true, segments: result.practiceSegments });
            const exported = playbackTimeline(result.text, { generated: true }).sentences;
            assert.deepEqual(sentences.map(sentence => sentence.text), exported.map(sentence => sentence.text));
            assert.equal(sentences[0].lang, startLang);
            assert.ok(sentences.some(sentence => sentence.lang !== startLang));
        }
    }
});

test('title-only slides survive both presentation layouts', () => {
    for (const slideMode of ['mixed', 'single']) {
        const result = merger.mergePresentation('# Opening', '# Ouverture', { startLang: 'fr', slideMode });
        assert.equal(result.text, '# Ouverture');
        assert.ok(result.frDur > 0);
    }
});

test('Live Mode budgets time for syllables and punctuation at the same average pace', () => {
    const timeline = playbackTimeline('I said: “Extraordinary results.”\n# Slide two\nTry again.');
    assert.ok(readingWeight('banana') > readingWeight('strength'));
    assert.ok(readingWeight('yes,') > readingWeight('yes'));
    assert.equal(timeline.sentences[1].text, '# Slide two');
    assert.ok(Math.abs(timeline.totalUnits * timeline.unitsToWords - 8) < 1e-10);
    assert.equal(readingWords('J’ai rela\u0302che\u0301 mon porte-parole').length, 4);
    const quoted = playbackTimeline('« Bonjour ! » Puis, on commence.').sentences;
    assert.equal(quoted[0].text, '« Bonjour ! »');
    assert.equal(quoted[1].text, 'Puis, on commence.');
});

test('English and French use separate syllable estimates with a timing fallback', () => {
    assert.equal(syllableEstimate('strength', 'en'), 1);
    assert.equal(syllableEstimate('banana', 'en'), 3);
    assert.equal(syllableEstimate('walked', 'en'), 1);
    assert.equal(syllableEstimate('wanted', 'en'), 2);
    assert.equal(syllableEstimate('banane', 'fr'), 2);
    assert.equal(syllableEstimate('l’école', 'fr'), 2);
    assert.equal(syllableEstimate('aujourd’hui', 'fr'), 3);
    assert.equal(syllableEstimate('arrivées', 'fr'), 3);
    assert.equal(syllableEstimate('pensent', 'fr'), 1);
    assert.equal(syllableEstimate('moment', 'fr'), 2);
    assert.ok(readingWeight('2026') > 0);
    assert.ok(readingWeight('你好') > 0);
});

test('pasted scripts can use automatic or explicit timing languages', () => {
    const script = 'We can start now. Nous pouvons commencer.\nRésumé.';
    const detected = playbackTimeline(script).sentences;
    assert.deepEqual(Array.from(detected, sentence => sentence.lang), ['en', 'fr', 'fr']);
    const explicit = playbackTimeline(script, { lang: 'en' }).sentences;
    assert.ok(explicit.every(sentence => sentence.lang === 'en'));
});

test('literal script punctuation is preserved and generated separators are skipped', () => {
    const script = 'Step A | Step B.\r\n***\r\n<b>Literal</b>';
    const direct = playbackTimeline(script).sentences;
    const generated = playbackTimeline(script, { generated: true }).sentences;
    assert.equal(direct[0].text, 'Step A | Step B.');
    assert.equal(direct[1].text, '***');
    assert.equal(direct[2].text, '<b>Literal</b>');
    assert.equal(generated.length, 2);
});

test('preview and playback count the same spoken words and explicit pauses', () => {
    const text = 'Elle a dit « nous sommes prêts à commencer ». [pause 2,5 s] On y va.';
    const metrics = spokenMetrics(text, 120);
    assert.equal(metrics.words, 11);
    assert.equal(metrics.seconds, 8);
    for (const pacing of ['words', 'syllables', 'phrases', 'manual']) {
        const timeline = playbackTimeline(text, { lang: 'fr', pacing });
        const summary = timelineSummary(timeline, 120);
        assert.ok(Math.abs(summary.totalMs - 8000) < 1e-8);
        assert.equal(summary.totals.fr.words, 11);
        assert.equal(timeline.sentences.find(sentence => sentence.cue).pauseMs, 2500);
    }
});

test('address titles, initials and French abbreviations stay with the spoken sentence', () => {
    const text = 'Dr. A. Chen will start. Voir p. ex. cette phrase.';
    const timeline = playbackTimeline(text);
    assert.deepEqual(Array.from(timeline.sentences, sentence => sentence.text),
        ['Dr. A. Chen will start.', 'Voir p. ex. cette phrase.']);
});

test('alignment review points out a number in a different paragraph and honors both-language locks', () => {
    const form = { mode: 'speech', englishText: 'Budget 20.\n\nTraining starts Monday.',
        frenchText: 'La formation commence lundi.\n\nBudget 20.' };
    const groups = context.alignmentGroups(form, merger);
    assert.equal(context.alignmentHint(groups[0], 0).index, 2);
    groups[0].fr.parts.reverse();
    form.frenchText = context.alignmentSource(groups, 'fr', 'speech');
    form.alignmentChoices = { 'p:0:0': 'both' };
    const base = merger.merge(form.englishText, form.frenchText);
    const result = context.applyAlignmentChoices(base, form, merger);
    assert.deepEqual(Array.from(result.practiceSegments, segment => segment.lang), ['en', 'fr', 'fr']);
    assert.match(result.text, /La formation commence lundi\./);
    assert.equal(context.voiceMatch(['Bonjour', 'tout', 'le', 'monde.'], 'euh bonjour tout le monde'), 4);
    assert.equal(context.voiceMatch(['Budget', '20'], 'une phrase différente'), 0);
});
