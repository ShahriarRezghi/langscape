/**
 * Translates the page. Items are translated when they come near the viewport, and
 * each distinct text only once, however often it appears.
 */

const BATCH_TEXTS = 16;
const BATCH_CHARS = 1500;

// How often a text may be rewritten by the page before it is left alone: clocks
// and countdowns would keep the model busy forever.
const MAX_REWRITES = 3;

const OBSERVED_CHANGES = {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: Object.keys(ATTRIBUTES)
};

// Embedded in another page: it does what that page does, and leaves the reporting to it.
const isEmbedded = window !== top;

let languages = {};        // { source, target }
let parallelRequests = 1;
let run = null;            // the translation the pill reports on: of the page as first seen, or a selection
let isWatching = false;    // translating whatever comes into view
let resumeWatching = false;
let isShowingOriginal = false;

const pill = createPill({
    isQuiet: isEmbedded,
    onStop: () => send('stop'),
    onIgnoreSite: async () => {
        await send('ignoreSite');
        pill.message(`${location.hostname} won't be auto-translated`);
    }
});

async function send(type, data) {
    const response = await chrome.runtime.sendMessage({ type, ...data });
    if (!response || response.error) throw new Error(response?.error ?? 'No answer from the extension');
    return response;
}

// ===== Texts to the model =====

let queue = [];                 // { text, block, resolve } waiting for the model
const translations = new Map(); // text -> promise of its translation, null if it failed
let activeRequests = 0;

function translateText({ text, block }) {
    if (!translations.has(text)) {
        translations.set(text, new Promise((resolve) => queue.push({ text, block, resolve })));
        queueMicrotask(sendBatches); // once all texts requested along with this one are in
    }
    return translations.get(text);
}

function distanceToViewport({ block }) {
    const { top, bottom } = block.getBoundingClientRect();
    return Math.max(0, -bottom, top - innerHeight);
}

function takeBatch() {
    const distances = new Map(queue.map((entry) => [entry, distanceToViewport(entry)]));
    queue.sort((a, b) => distances.get(a) - distances.get(b));
    let size = 0;
    let chars = 0;
    while (size < Math.min(queue.length, BATCH_TEXTS)) {
        chars += queue[size].text.length;
        if (size && chars > BATCH_CHARS) break;
        size++;
    }
    return queue.splice(0, size);
}

async function sendBatches() {
    if (activeRequests >= parallelRequests || !queue.length) return;
    activeRequests++;
    const currentQueue = queue;
    const batch = takeBatch();
    sendBatches();
    try {
        const response = await send('translate', { texts: batch.map(({ text }) => text), ...languages });
        if (queue === currentQueue) { // else it was stopped meanwhile
            if (run) {
                run.texts += batch.length;
                run.cached += response.cached;
            }
            batch.forEach(({ resolve }, i) => resolve(response.translations[i]));
        }
    } catch (error) {
        if (queue === currentQueue) fail(error);
    }
    activeRequests--;
    sendBatches();
}

// ===== Items =====

async function translateItem(item) {
    if (!items.has(item)) return; // the page has changed it since
    run?.items.add(item);
    item.state = 'pending';
    const translation = await translateText(item);
    if (!items.has(item)) {
        // the page has changed it meanwhile
    } else if (translation === null) {
        item.state = 'failed';
    } else if (translation === item.text) {
        item.state = 'unchanged';
    } else if (applyTranslation(item, translation)) {
        item.state = 'translated';
    } else { // broken tags: translate it node by node
        dropItem(item);
        item.nodes.map((node) => addItem([node])).filter(Boolean).forEach(translateItem);
    }
    reportRun();
}

function dropItem(item) {
    removeItem(item);
    run?.items.delete(item);
}

// ===== Runs =====

// Start a run, or join the one in progress. Resolves when it is over.
function startRun(label, translate, isAuto = false) {
    if (run) return run.promise;
    const thisRun = {
        label, isAuto, hasStarted: false, percent: 0, items: new Set(), texts: 0, cached: 0, ...Promise.withResolvers()
    };
    run = thisRun;
    send('page', describePage()).then((info) => {
        if (run !== thisRun) return; // stopped meanwhile
        pill.setSeason(info.season);
        pill.progress(0, isAuto);
        languages = { source: info.source, target: info.target };
        parallelRequests = info.parallelRequests;
        run.hasStarted = true;
        translate();
    }).catch(fail);
    return thisRun.promise;
}

function endRun() {
    run?.resolve();
    run = null;
}

function reportRun() {
    if (!run?.hasStarted) return;
    const counts = { pending: 0, translated: 0, unchanged: 0, failed: 0 };
    for (const { state } of run.items) counts[state]++;
    const total = run.items.size;
    if (counts.pending) {
        run.percent = Math.round((total - counts.pending) / total * 100);
        pill.progress(run.percent, run.isAuto);
        return;
    }
    const cachedPercent = Math.round(run.cached / run.texts * 100);
    pill.message([
        `Translated ${counts.translated}/${total - counts.unchanged} ${run.label}`,
        counts.failed && `${counts.failed} failed`,
        counts.unchanged && `${counts.unchanged} left as is`,
        cachedPercent && `${cachedPercent}% from cache`
    ].filter(Boolean).join(', '));
    endRun();
}

function stop() {
    isWatching = false;
    viewObserver.disconnect();
    pageObserver.disconnect();
    restored.clear();
    itemsToCome.clear();
    hostsToCome.clear();
    clearInterval(hostTimer);
    changedRoots.clear();
    translations.clear();
    queue = [];
    endRun();
}

function fail(error) {
    console.error('[Langscape]', error);
    stop();
    pill.message(error.message, true);
}

function describePage() {
    const language = document.documentElement.lang
        || document.querySelector('meta[http-equiv=content-language i]')?.content || '';
    const sample = language ? '' : (document.body?.innerText ?? '').slice(0, 5000);
    return { language, sample };
}

function translatePage(isAuto) {
    if (run) return run.promise;
    stop();
    items.forEach(removeItem); // start from the original text
    isShowingOriginal = false;
    isWatching = true;
    return startRun('elements', () => {
        watchPage();
        if (items.size) return;
        if (isEmbedded) return endRun(); // its text may be yet to come
        stop();
        pill.message('No translatable text found', true);
    }, isAuto);
}

function translateSelection() {
    return startRun('selected elements', () => {
        const selection = getSelection();
        const isSelected = (node) => node.nodeType === Node.TEXT_NODE
            && !selection.isCollapsed && selection.containsNode(node, true);
        // Text still waiting to come into view, or shown as the original again, is wanted now.
        [...items].filter((item) => (isShowingOriginal || !item.translated) && item.nodes.some(isSelected))
            .forEach(removeItem);
        const texts = collectNodes(document.body).texts.filter(isSelected);
        const selected = addItems({ texts, attributes: [] }, languages.target);
        selected.forEach(translateItem);
        if (selected.length) return;
        endRun();
        pill.message('No translatable text selected', true);
    });
}

// ===== Watching the page =====

const itemsToCome = new Map(); // element -> the items to translate when it comes into view

// Up to one screen below the viewport counts as in view.
const viewObserver = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        viewObserver.unobserve(target);
        itemsToCome.get(target)?.forEach(translateItem);
        itemsToCome.delete(target);
    }
    reportRun();
}, { rootMargin: '0px 0px 100% 0px' });

function watchItem(item) {
    // The page title and dropdown options have no place of their own on the page.
    const element = item.block.closest('head') ? document.body : item.block.closest('select') ?? item.block;
    if (!itemsToCome.has(element)) itemsToCome.set(element, []);
    itemsToCome.get(element).push(item);
    viewObserver.observe(element);
}

function watchContent(root) {
    const nodes = collectNodes(root);
    nodes.shadowRoots.forEach((shadowRoot) => pageObserver.observe(shadowRoot, OBSERVED_CHANGES));
    addItems(nodes, languages.target).forEach(watchItem);
    nodes.hosts.forEach((host) => hostsToCome.add(host));
}

// Custom elements often get their shadow root well after they appear on the page, and
// no observer tells when.
const hostsToCome = new Set();
let hostTimer = null;

function checkHosts() {
    for (const host of hostsToCome) {
        const hasContent = shadowRootOf(host);
        if (hasContent || !host.isConnected) hostsToCome.delete(host);
        if (hasContent) watchContent(host);
    }
}

function watchPage() {
    isWatching = true;
    pageObserver.observe(document.documentElement, OBSERVED_CHANGES);
    [...items].filter((item) => !item.translated).forEach(watchItem);
    watchContent(document.documentElement);
    clearInterval(hostTimer);
    hostTimer = setInterval(checkHosts, 1000);
}

const changedRoots = new Set(); // where the page has new text; handled together, a moment later
const restored = new Set();     // nodes whose translation was put back since then
let changeTimer = null;
const rewrites = new WeakMap(); // parent -> how often its text was rewritten

const pageObserver = new MutationObserver((changes) => {
    for (const { type, target, attributeName, addedNodes, removedNodes } of changes) {
        if (type === 'characterData') {
            onRewrite(target);
        } else if (type === 'attributes') {
            onRewrite(target.getAttributeNode(attributeName));
        } else {
            for (const added of addedNodes) {
                if (added.nodeType !== Node.TEXT_NODE) changedRoots.add(added);
                else if (!removedNodes.length || !isLive(target, added.nodeValue)) changedRoots.add(target);
            }
        }
    }
    pageObserver.takeRecords(); // the changes made here
    changeTimer ??= setTimeout(() => {
        changeTimer = null;
        const roots = [...changedRoots].filter((root) => root.isConnected);
        changedRoots.clear();
        roots.forEach(watchContent);
        [...restored].map((node) => itemOf.get(node)).filter((item) => item?.translated).forEach(showTranslation);
        restored.clear();
    }, 300);
});

function onRewrite(node) {
    const parent = node && parentOf(node);
    if (!parent?.isConnected) return; // removed since
    const item = itemOf.get(node);
    const i = item?.nodes.indexOf(node);
    const text = node.nodeValue;
    if (item && text === (item.translated ?? item.originals)[i]) return; // our own change
    if (item && text === item.originals[i]) {
        // Rendered again by the page: put the translation back. If that happens again
        // soon, it waits for the timer, or a page insisting on its text would loop forever.
        if (!restored.has(node)) node.nodeValue = item.translated[i];
        restored.add(node);
    } else if (!isTranslatable(text)) {
        if (item?.translated) item.originals[i] = item.translated[i] = text; // a number in a sentence
    } else if (!isLive(parent, text)) {
        if (item) dropItem(item);
        changedRoots.add(item?.block ?? parent);
    }
}

function isLive(parent, text) {
    if (!isTranslatable(text) || translations.has(text.trim())) return false;
    const count = (rewrites.get(parent) ?? 0) + 1;
    rewrites.set(parent, count);
    return count > MAX_REWRITES;
}

// ===== Requests from the popup and the context menu =====

// The other sites with a sizable part of the page: the extension may not have access to them.
function embeddedOrigins() {
    const origins = [...document.querySelectorAll('iframe[src]')].filter((frame) => {
        const { width, height, top, bottom } = frame.getBoundingClientRect();
        return width >= 200 && height >= 100 && bottom > 0 && top < innerHeight && frame.checkVisibility();
    }).map((frame) => URL.parse(frame.src)?.origin);
    return [...new Set(origins)].filter((origin) => /^http/.test(origin) && origin !== location.origin);
}

const handlers = {
    status: () => ({
        percent: run && run.percent, // null when nothing is being translated
        hasTranslations: [...items].some((item) => item.translated),
        isComplete: isWatching || (isShowingOriginal && resumeWatching), // the whole page, not a part of it
        isShowingOriginal,
        target: languages.target,
        embedded: embeddedOrigins()
    }),
    translatePage: ({ isAuto }) => translatePage(isAuto),
    translateSelection,

    stop() {
        stop();
        pill.message('Translation stopped');
    },

    showOriginal() {
        if (!isShowingOriginal) {
            resumeWatching = isWatching;
            stop();
            isShowingOriginal = true;
            [...items].forEach(showOriginal);
            pill.message('Showing original text');
        }
        return handlers.status();
    },

    showTranslation() {
        if (isShowingOriginal) {
            isShowingOriginal = false;
            [...items].filter((item) => item.translated).forEach(showTranslation);
            if (resumeWatching) watchPage();
            pill.message('Showing translation');
        } else if (isEmbedded && !isWatching) {
            translatePage(); // it was not there when the page was translated
        }
        return handlers.status();
    }
};

chrome.runtime.onMessage.addListener(({ type, ...data }, sender, sendResponse) => {
    const result = handlers[type](data);
    if (isEmbedded) return false; // only the page itself answers
    Promise.resolve(result).then(sendResponse);
    return true; // the response may come later
});

send('loaded', describePage());
