/** Shows the original of a translated text when the mouse rests on it. */

const REST_TIME = 600; // ms

let tipItem = null; // whose original is shown
let restTimer = null;

// The translated item under the mouse. Only over the text itself, not the empty space around it.
function itemAt(event) {
    const { clientX: x, clientY: y } = event;
    const node = [...event.composedPath()[0].childNodes].find((child) => {
        if (!itemOf.get(child)?.translated) return false;
        const range = new Range();
        range.selectNodeContents(child);
        const { left, right, top, bottom } = range.getBoundingClientRect();
        return x >= left && x <= right && y >= top && y <= bottom;
    });
    return itemOf.get(node) ?? null;
}

async function showTip(item, x, y) {
    tipItem = item;
    const { settings } = await chrome.storage.local.get('settings');
    if (tipItem !== item || settings?.showOriginalOnHover === false) return;
    pill.tip(item.text.replace(/<\/?t\d+>/g, ''), x, y);
}

function hideTip() {
    clearTimeout(restTimer);
    if (tipItem) pill.tip('');
    tipItem = null;
}

document.addEventListener('mousemove', (event) => {
    const item = isShowingOriginal ? null : itemAt(event);
    if (item && item === tipItem) return; // still reading it
    hideTip();
    if (item) restTimer = setTimeout(showTip, REST_TIME, item, event.clientX, event.clientY);
}, { passive: true });

for (const type of ['mousedown', 'keydown', 'scroll']) {
    document.addEventListener(type, hideTip, { capture: true, passive: true });
}
document.documentElement.addEventListener('mouseleave', hideTip);
