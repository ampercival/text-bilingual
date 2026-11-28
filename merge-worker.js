importScripts('merger.js?v=2', 'practice.js?v=2');

self.onmessage = ({ data: { form, wpm } }) => {
    try {
        const merger = new BilingualMerger();
        merger.wpm = wpm;
        self.postMessage(merger.mergePresentation(form.englishText, form.frenchText, form));
    } catch {
        self.postMessage(null);
    }
};
