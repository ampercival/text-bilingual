function alignmentGroups(form, merger) {
    if (form.mode === 'speech') {
        return [{ en: { parts: merger.parseParagraphs(form.englishText) },
            fr: { parts: merger.parseParagraphs(form.frenchText) } }];
    }
    const slides = {
        en: merger.parseSlides(form.englishText),
        fr: merger.parseSlides(form.frenchText)
    };
    return Array.from({ length: Math.max(slides.en.length, slides.fr.length) }, (_, index) =>
        Object.fromEntries(['en', 'fr'].map(lang => {
            const slide = slides[lang][index];
            return [lang, slide ? { title: slide.title, parts: [...slide.paragraphs] } : { parts: [] }];
        })));
}

function alignmentSource(groups, lang, mode) {
    return groups.flatMap(group => {
        const { title, parts } = group[lang];
        if (mode === 'speech') return [parts.join('\n\n')];
        return title ? [[title, ...parts].join('\n\n')] : [];
    }).join('\n\n');
}

function alignmentKey(slide, pair) {
    return pair === undefined ? `s:${slide}` : `p:${slide}:${pair}`;
}

function numberAnchors(text) {
    return new Set(text?.match(/\b\d+(?:[.,]\d+)?\b/g)?.map(number => number.replace(',', '.')) ?? []);
}

function alignmentHint(group, pair) {
    const en = group.en.parts[pair];
    const fr = group.fr.parts[pair];
    if (!en || !fr) return { key: 'alignmentMissing' };
    const anchors = numberAnchors(en);
    const other = numberAnchors(fr);
    if (anchors.size && ![...anchors].some(anchor => other.has(anchor))) {
        const neighbor = group.fr.parts.findIndex((part, index) =>
            index !== pair && [...numberAnchors(part)].some(anchor => anchors.has(anchor)));
        if (neighbor >= 0) return { key: 'alignmentNumberSuggestion', index: neighbor + 1 };
    }
    if ((anchors.size || other.size) && ![...anchors].some(anchor => other.has(anchor))) {
        return { key: 'alignmentNumbers' };
    }
    return null;
}

function applyAlignmentChoices(result, form, merger) {
    const choices = form.alignmentChoices ?? {};
    if (!Object.keys(choices).length) return result;
    const source = result.practiceSegments;
    const groups = alignmentGroups(form, merger);
    const presentation = form.mode === 'presentation';
    const single = presentation && form.slideMode === 'single';
    const planned = [];
    const handled = new Set();
    for (const segment of source) {
        const slide = segment.slide ?? 0;
        const pair = segment.pair;
        const key = alignmentKey(slide, pair);
        const choice = choices[key];
        if (!choice || (presentation && !single && pair === undefined)) {
            planned.push(segment);
            continue;
        }
        if (handled.has(key)) continue;
        handled.add(key);
        const languages = choice === 'both' ? [segment.lang, segment.lang === 'en' ? 'fr' : 'en'] : [choice];
        for (const [index, lang] of languages.entries()) {
            const side = groups[slide][lang];
            if (single) {
                const body = side.parts.join('\n\n');
                const text = index ? body : [side.title, body].filter(Boolean).join('\n');
                if (text) planned.push({ text, lang, slide });
            } else {
                const text = side.parts[pair];
                if (text) planned.push({ ...segment, text, lang });
            }
        }
    }
    if (!handled.size) return result;
    const bySlide = [];
    if (presentation) {
        for (const segment of planned) (bySlide[segment.slide] ??= []).push(segment.text);
    }
    return { ...result, practiceSegments: planned,
        text: presentation ? bySlide.map(parts => parts.join('\n\n')).join('\n\n---\n\n')
            : planned.map(segment => segment.text).join('\n\n***\n\n') };
}

class AlignmentReview {
    constructor({ merger, save, copy }) {
        this.merger = merger;
        this.save = save;
        this.copy = copy;
        this.dialog = document.getElementById('alignment-modal');
        this.content = document.getElementById('alignment-content');
        document.getElementById('alignment-close').addEventListener('click', () => this.dialog.close());
        document.getElementById('alignment-apply').addEventListener('click', () => this.apply());
    }

    open(form, result) {
        this.form = form;
        this.result = result;
        this.groups = alignmentGroups(form, this.merger);
        this.choices = { ...form.alignmentChoices };
        this.changed = false;
        this.render();
        this.dialog.showModal();
    }

    apply() {
        const { mode } = this.form;
        const { en, fr } = this.changed ? {
            en: alignmentSource(this.groups, 'en', mode),
            fr: alignmentSource(this.groups, 'fr', mode)
        } : { en: this.form.englishText, fr: this.form.frenchText };
        this.dialog.close();
        this.save(en, fr, this.choices);
    }

    render(focusKey) {
        const t = this.copy();
        const selected = new Map();
        for (const segment of this.result?.practiceSegments ?? []) {
            const key = alignmentKey(segment.slide ?? 0, segment.pair);
            const current = selected.get(key);
            selected.set(key, current && current !== segment.lang ? 'both' : segment.lang);
        }
        const presentation = this.form.mode === 'presentation';
        const single = presentation && this.form.slideMode === 'single';
        this.content.replaceChildren(...this.groups.map((group, slide) => {
            const section = document.createElement(presentation ? 'details' : 'section');
            section.className = 'alignment-section';
            if (presentation) {
                section.open = slide === 0 || Boolean(focusKey?.startsWith(`${slide}:`));
                const title = document.createElement('summary');
                title.textContent = t.alignmentSlide(slide + 1, group.en.title || group.fr.title || '');
                section.append(title);
                const heading = this.row(t.alignmentHeadings);
                for (const lang of ['en', 'fr']) {
                    const cell = this.cell(lang, group[lang].title, t);
                    if (group[lang].title) {
                        for (const direction of [-1, 1]) {
                            const next = slide + direction;
                            if (!this.groups[next]?.[lang].title) continue;
                            const button = this.action(t.alignmentMoveSlide(lang, direction), `${next}:slide:${lang}`, () => {
                                [group[lang], this.groups[next][lang]] = [this.groups[next][lang], group[lang]];
                            });
                            cell.append(button);
                        }
                    }
                    heading.append(cell);
                }
                if (single) heading.append(this.languageChoice(alignmentKey(slide), selected, t));
                section.append(heading);
            }
            const length = Math.max(group.en.parts.length, group.fr.parts.length);
            for (let pair = 0; pair < length; pair++) {
                const row = this.row(t.alignmentPair(pair + 1));
                for (const lang of ['en', 'fr']) {
                    const { parts } = group[lang];
                    const cell = this.cell(lang, parts[pair], t);
                    if (parts[pair] !== undefined) {
                        for (const direction of [-1, 1]) {
                            const next = pair + direction;
                            if (parts[next] === undefined) continue;
                            cell.append(this.action(t.alignmentMove(lang, direction), `${slide}:${next}:${lang}`, () => {
                                [parts[pair], parts[next]] = [parts[next], parts[pair]];
                            }));
                        }
                        if (parts[pair + 1] !== undefined) {
                            cell.append(this.action(t.alignmentJoin(lang), `${slide}:${pair}:${lang}`, () => {
                                parts.splice(pair, 2, [parts[pair], parts[pair + 1]].join('\n'));
                            }));
                        }
                    }
                    row.append(cell);
                }
                const hint = alignmentHint(group, pair);
                if (hint) {
                    const notice = document.createElement('p');
                    notice.className = 'alignment-note';
                    notice.textContent = hint.index ? t[hint.key](hint.index) : t[hint.key];
                    row.append(notice);
                }
                if (!single && group.en.parts[pair] && group.fr.parts[pair]) {
                    row.append(this.languageChoice(alignmentKey(slide, pair), selected, t));
                }
                section.append(row);
            }
            return section;
        }));
        if (focusKey) {
            const next = Array.from(this.content.querySelectorAll('[data-alignment-focus]'))
                .find(button => button.dataset.alignmentFocus === focusKey);
            (next ?? document.getElementById('alignment-apply')).focus();
        }
    }

    row(label) {
        const row = document.createElement('div');
        row.className = 'alignment-row';
        const title = document.createElement('h3');
        title.textContent = label;
        row.append(title);
        return row;
    }

    cell(lang, text, t) {
        const cell = document.createElement('div');
        cell.className = 'alignment-cell';
        const label = document.createElement('strong');
        label.textContent = lang === 'en' ? t.english : t.french;
        const body = document.createElement('p');
        body.lang = text ? lang : document.documentElement.lang;
        body.textContent = text || t.alignmentEmpty;
        cell.append(label, body);
        return cell;
    }

    action(label, focusKey, edit) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'text-btn';
        button.textContent = label;
        button.dataset.alignmentFocus = focusKey;
        button.addEventListener('click', () => {
            edit();
            this.changed = true;
            this.result = null;
            this.choices = {};
            this.render(focusKey);
        });
        return button;
    }

    languageChoice(key, selected, t) {
        const label = document.createElement('label');
        label.className = 'alignment-choice';
        label.textContent = t.alignmentDelivery;
        const select = document.createElement('select');
        const names = { en: t.english, fr: t.french, both: t.alignmentBoth };
        const inferred = selected.get(key);
        const auto = inferred ? t.alignmentAutoSelected(names[inferred]) : t.alignmentAuto;
        for (const [value, text] of Object.entries({ auto, ...names })) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = text;
            select.append(option);
        }
        select.value = this.choices[key] ?? 'auto';
        select.addEventListener('change', () => {
            if (select.value === 'auto') delete this.choices[key];
            else this.choices[key] = select.value;
        });
        label.append(select);
        return label;
    }
}
