/**
 * The translatable text of the page, as items. An item is what the model sees as
 * one text: a whole paragraph, heading, list item... or an attribute.
 *
 * Its nodes are Text and Attr nodes, which both hold their text in nodeValue. Links
 * and other inline elements are tagged: "Read <t0>the manual</t0> before that." The
 * model translates the sentence as a whole, and keeps the tags. Each text belongs to
 * the node that came after the same tag in the original.
 */

const SKIPPED = 'script, style, noscript, iframe, object, embed, svg, canvas, video, audio, ' +
    'code, pre, kbd, samp, [translate=no]';

// Attributes with visible text, and the elements where they are visible.
const ATTRIBUTES = {
    title: '*',
    placeholder: 'input, textarea',
    value: 'input[type=submit], input[type=button], input[type=reset]'
};

// Paragraphs are split at the first sentence end after this many texts or characters:
// the model loses track of the tags in longer ones.
const SPLIT_NODES = 6;
const SPLIT_CHARS = 500;
const sentences = new Intl.Segmenter([], { granularity: 'sentence' });

const hasLetters = (text) => /\p{L}/u.test(text);

// Not single characters, numbers and symbols, nor URLs and encoded data.
const isTranslatable = (text) => text.trim().length > 1 && hasLetters(text) && !/^\s*[!-~]{40,}\s*$/.test(text);

const items = new Set();
const itemOf = new WeakMap(); // node -> its item

// Closed shadow roots included: cookie banners often use them. Chrome and Firefox
// each have their own way in.
const shadowRootOf = (element) => chrome.dom
    ? element instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(element)
    : element.openOrClosedShadowRoot;

// The text, attribute and shadow root nodes under root that have no item yet, and the
// custom elements that may still get a shadow root.
function collectNodes(root, found = { texts: [], attributes: [], shadowRoots: [], hosts: [] }) {
    const element = root.nodeType === Node.TEXT_NODE ? root.parentElement : root;
    if (element?.closest?.(SKIPPED)) return found; // closest: a shadow root has none
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
        node.nodeType === Node.ELEMENT_NODE && node.matches(SKIPPED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);

    for (let node = root; node; node = walker.nextNode()) {
        const { nodeType, parentElement: parent } = node;
        if (nodeType === Node.TEXT_NODE) {
            const isUserInput = parent?.isContentEditable || parent?.tagName === 'TEXTAREA';
            if (parent && !isUserInput && !itemOf.has(node)) found.texts.push(node);
        } else if (nodeType === Node.ELEMENT_NODE) {
            for (const [name, selector] of Object.entries(ATTRIBUTES)) {
                const attribute = node.getAttributeNode(name);
                if (attribute && node.matches(selector) && !itemOf.has(attribute)) found.attributes.push(attribute);
            }
            const shadowRoot = shadowRootOf(node);
            if (shadowRoot) {
                found.shadowRoots.push(shadowRoot);
                collectNodes(shadowRoot, found);
            } else if (node.localName.includes('-')) {
                found.hosts.push(node);
            }
        }
    }
    return found;
}

// The element of an attribute or text. For text it can also be a shadow root, or null.
const parentOf = (node) => node.ownerElement ?? node.parentNode;

// The element whose sentence a node is part of: the nearest that is not inline.
function blockOf(node) {
    let element = parentOf(node);
    if (node.nodeType === Node.ATTRIBUTE_NODE) return element;
    while (element.parentElement && /^(inline|contents)$/.test(getComputedStyle(element).display)) {
        element = element.parentElement;
    }
    return element;
}

// Create the items of these nodes, except for blocks declared to be in the
// target language.
function addItems({ texts, attributes }, target) {
    const paragraphs = [];
    let block;
    for (const node of texts) {
        const nodeBlock = blockOf(node);
        if (nodeBlock !== block) paragraphs.push([]);
        block = nodeBlock;
        paragraphs.at(-1).push(node);
    }
    const groups = paragraphs.flatMap(splitParagraph);
    for (const attribute of attributes) groups.push([attribute]);
    const isInTarget = ([node]) => parentOf(node).closest('[lang]:not(html)')?.matches(`:lang(${target})`);
    return groups.filter((nodes) => !isInTarget(nodes)).map(addItem).filter(Boolean);
}

// Divide the text nodes of a long paragraph into groups of whole sentences, and always
// between lines if the page shows line breaks as they are. A node that is part of two
// groups becomes two.
function splitParagraph(nodes) {
    const text = nodes.map((node) => node.nodeValue).join('');
    const showsLines = text.includes('\n') && /^(pre|break)/.test(getComputedStyle(parentOf(nodes[0])).whiteSpace);
    // Text without any punctuation can also be split between words, if it is very long.
    const starts = [...sentences.segment(text)].flatMap(({ index, segment }) =>
        [index, ...[...segment.matchAll(/.{1000,}?\s/gs)].map((part) => index + part.index + part[0].length)]);
    const groups = [[]];
    let groupStart = 0;
    let nodeStart = 0;
    for (let node of nodes) {
        const nodeEnd = nodeStart + node.nodeValue.length;
        for (const index of starts.filter((start) => start >= nodeStart && start < nodeEnd)) {
            const count = groups.at(-1).filter((other) => hasLetters(other.nodeValue)).length;
            const isNewLine = showsLines && text[index - 1] === '\n';
            if (!isNewLine && count < SPLIT_NODES && index - groupStart < SPLIT_CHARS) continue;
            if (index > nodeStart) {
                groups.at(-1).push(node);
                node = node.splitText(index - nodeStart);
                nodeStart = index;
            }
            groups.push([]);
            groupStart = index;
        }
        groups.at(-1).push(node);
        nodeStart = nodeEnd;
    }
    return groups;
}

// Create the item of these nodes. Returns null if there is nothing to translate.
function addItem(nodes) {
    const allText = nodes.map((node) => node.nodeValue).join('').trim();
    if (!isTranslatable(allText)) return null;
    const block = blockOf(nodes[0]);
    const slots = new Map(); // tag -> the node of the text after it, or null if that text is not to be changed
    const open = [];         // the tagged elements around the current node
    const numbers = new Map(); // tagged element -> its number
    let text = '';
    let lastTag = '';
    const addTag = (tag) => { text += lastTag = tag; };
    const openTag = (element) => {
        numbers.set(element, numbers.size);
        open.push(element);
        addTag(`<t${numbers.get(element)}>`);
    };
    const closeTag = () => addTag(`</t${numbers.get(open.pop())}>`);

    for (const node of nodes) {
        const path = taggedPath(node, block, allText);
        while (open.some((element, i) => element !== path[i])) closeTag();
        if (node.nodeValue.trim()) {
            path.slice(open.length).forEach(openTag);
            const isFixed = path.length > 0 && !hasLetters(path.at(-1).textContent);
            if (slots.get(lastTag)) openTag(node); // two texts in a row, around a line break for example
            if (!slots.has(lastTag)) slots.set(lastTag, isFixed ? null : node);
        }
        text += node.nodeValue;
    }
    while (open.length) closeTag();

    const item = { block, slots, nodes: [...slots.values()].filter(Boolean), text: text.replace(/\s+/g, ' ').trim() };
    item.originals = item.nodes.map((node) => node.nodeValue);
    for (const node of item.nodes) itemOf.set(node, item);
    items.add(item);
    return item;
}

// The elements between a block and one of its nodes that need a tag: not those with
// the same text as their parent, nor any inside one without letters, like "[2]".
function taggedPath(node, block, allText) {
    const elements = [];
    for (let element = node.parentElement; element && element !== block; element = element.parentElement) {
        elements.unshift(element);
    }
    const path = [];
    let outerText = allText;
    for (const element of elements) {
        const text = element.textContent.trim();
        if (text === outerText) continue;
        path.push(element);
        if (!hasLetters(text)) break;
        outerText = text;
    }
    return path;
}

function removeItem(item) {
    showOriginal(item);
    for (const node of item.nodes) itemOf.delete(node);
    items.delete(item);
}

// Split a translation into the text of each node. Returns null if its tags are too
// broken for that. Of many tags a few may be missing: the model has then put those
// words in the text around them, and a sentence without one of its links reads better
// than one translated in fragments.
function splitTranslation({ nodes, slots }, translation) {
    if (slots.size === 1) return [translation.replace(/<\/?t\d+>/g, '')];
    const pieces = ['', ...translation.split(/(<\/?t\d+>)/)]; // [tag, text, tag, text, ...]
    const tags = pieces.filter((_, i) => i % 2 === 0);
    if (new Set(tags).size < tags.length) return null;

    const texts = new Map(nodes.map((node) => [node, '']));
    let node = tags.map((tag) => slots.get(tag)).find(Boolean);
    if (!node) return null;
    tags.forEach((tag, i) => {
        const text = pieces[2 * i + 1];
        if (slots.get(tag) === null || !slots.has(tag) && !text.trim()) return;
        node = slots.get(tag) ?? node; // text where the original had none joins the one before
        texts.set(node, texts.get(node) + text);
    });

    const tagged = [...slots].filter(([tag, slot]) => slot && /<t/.test(tag));
    const lost = tagged.filter(([, slot]) => !texts.get(slot).trim());
    return lost.length > tagged.length / 3 ? null : nodes.map((other) => texts.get(other));
}

const endsUnspaced = (text) => /[\u3000-\u9fff\uff00-\uffef]$/.test(text);

// Keep the original's space around a text, or else the translation's own.
function fitSpacing(original, text, isLast) {
    const [before, after] = [/^\s*/, /\s*$/].map((edge) => original.match(edge)[0] || text.match(edge)[0]);
    // Japanese and Chinese have no space between sentences. In another language, what
    // follows this item needs one.
    const isUnspaced = isLast && !after && endsUnspaced(original) && !endsUnspaced(text.trim());
    return before + text.trim() + (isUnspaced ? ' ' : after);
}

// Put a translation into the page. Returns false if its tags are broken.
function applyTranslation(item, translation) {
    const texts = splitTranslation(item, translation);
    if (!texts) return false;
    item.translated = texts.map((text, i) => fitSpacing(item.originals[i], text, i === texts.length - 1));
    showTranslation(item);
    return true;
}

// Swap the texts of an item, except where the page has changed them meanwhile.
function swapTexts(item, from, to) {
    item.nodes.forEach((node, i) => {
        if (node.nodeValue === from[i]) node.nodeValue = to[i];
    });
}

const showTranslation = (item) => swapTexts(item, item.originals, item.translated);
const showOriginal = (item) => item.translated && swapTexts(item, item.translated, item.originals);
