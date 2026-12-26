export const CONTENT_SCRIPTS = ['content/pill.js', 'content/items.js', 'content/hover.js', 'content/content.js'];

// Send a request to the content scripts of a tab, in the page and in the pages embedded
// in it, or in one of them only. Injects the scripts first where they are missing: the
// browser runs them by itself only on sites the extension may always access. The answer
// is that of the page itself.
export async function askTab(tabId, type, frameId) {
    const frames = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true }, func: () => typeof handlers === 'undefined', injectImmediately: true
    });
    await Promise.all(frames.filter(({ result }) => result).map(({ frameId }) => {
        const isPage = frameId === 0;
        const injection = chrome.scripting.executeScript({
            target: { tabId, frameIds: [frameId] },
            files: CONTENT_SCRIPTS.map((file) => `/${file}`),
            injectImmediately: !isPage // not to wait for slow ads
        });
        return isPage ? injection : injection.catch(() => {}); // it may be gone already
    }));
    return chrome.tabs.sendMessage(tabId, { type }, frameId === undefined ? {} : { frameId });
}

export const getStatus = (tabId) => chrome.tabs.sendMessage(tabId, { type: 'status' }, { frameId: 0 });

// Can the page switch between the original and its translation into this language?
export const isTranslated = ({ isShowingOriginal, isComplete, hasTranslations, target }, language) =>
    isShowingOriginal || (isComplete && hasTranslations && target === language);
