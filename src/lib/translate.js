import * as cache from './cache.js';
import { detectLanguage, languageName } from './languages.js';
import { complete, getModel } from './server.js';
import { getSettings } from './settings.js';

// Numbered lines are over twice as fast as JSON, with the same translations.
const PROMPT_VERSION = '2'; // part of the cache key: bump it when the prompt changes
const systemPrompt = (source, target) => `You translate web page text from ${source} into ${target}.
Pages often mix languages. Rules:
- Any part that is already in ${target} must be copied exactly, character for character. A text written entirely in ${target} is returned unchanged.
- Translate everything else, including ${source} words built on ${target} loan words.
- Keep names, brands, code, URLs, numbers and units as they are.
- Keep the tone, and keep short interface labels short.
- Tags like <t1>...</t1> mark links and formatting: keep every tag, around the words it belongs to.
Each input line is "[N]: text". Answer with exactly one line per input, "[N]: translation", in the same order, and nothing else.`;

// "[N]: translation" lines -> [[N, translation], ...]
function parseAnswer(answer) {
    return [...answer.matchAll(/^\s*\[?(\d+)\]?\s*[:.](.*\p{L}.*)$/gmu)]
        .map(([, number, translation]) => [Number(number), translation.trim()]);
}

// On a page in another language, texts shorter than this are always translated:
// "Die Information" passes for English.
const MIN_DETECTABLE = 40;

// Is every clause of the text certain to be in this language? A quote in another
// language would go unnoticed in the text as a whole.
async function isInLanguage(text, language) {
    const clauses = text.replace(/<\/?t\d+>/g, '').split(/[.!?:;"“”„«»()[\]|•·–—]+/)
        .filter((clause) => /\p{L}{2}/u.test(clause));
    const detected = await Promise.all(clauses.map((clause) => detectLanguage(clause.trim())));
    return detected.length > 0 && detected.every((code) => code === language);
}

/**
 * Translate distinct texts between two language codes; source is '' if unknown.
 * Texts already in the target language are returned as they are, and null stands
 * for a text the model failed to translate. Nothing of a private window is stored.
 */
export async function translate(texts, source, target, isPrivate) {
    const results = new Map(); // text -> translation
    const missing = () => texts.filter((text) => !results.has(text));

    await Promise.all(texts.map(async (text) => {
        if (source && text.length < MIN_DETECTABLE) return;
        if (await isInLanguage(text, target)) results.set(text, text);
    }));

    const server = await getSettings();
    const model = await getModel(server);
    const keyOf = (text) => [model, source, target, PROMPT_VERSION, text].join('\0');
    const wanted = missing();
    const found = await cache.getAll(wanted.map(keyOf));
    wanted.forEach((text, i) => found[i] && results.set(text, found[i]));

    const targetName = languageName(target);
    const system = systemPrompt(source ? languageName(source) : 'the original language', targetName);
    const ask = async (batch) => {
        const lines = batch.map((text, i) => `[${i}]: ${text}`).join('\n');
        const answer = await complete(server, model, system, `Translate to ${targetName}:\n${lines}`);
        for (const [i, translation] of parseAnswer(answer)) {
            if (i < batch.length && !results.has(batch[i])) results.set(batch[i], translation);
        }
    };
    const uncached = missing();
    if (uncached.length) await ask(uncached);
    for (const text of missing()) await ask([text]); // whatever did not come back, one by one

    if (!isPrivate) await cache.setAll(uncached.filter((text) => results.has(text)).map((text) => [keyOf(text), results.get(text)]));
    return {
        translations: texts.map((text) => results.get(text) ?? null),
        cached: wanted.length - uncached.length
    };
}
