import { baseLanguage, detectLanguage } from './lib/languages.js';
import { seasonOf } from './lib/seasons.js';
import { ALL_SITES, findSite, getSettings, saveSettings } from './lib/settings.js';
import { askTab, CONTENT_SCRIPTS, getStatus, isTranslated } from './lib/tabs.js';
import { translate } from './lib/translate.js';

async function sourceLanguage({ language, sample }) {
    return baseLanguage(language) || await detectLanguage(sample);
}

const hostOf = (url) => URL.parse(url)?.hostname ?? '';

// Requests from the content scripts, each with its sender.
const handlers = {
    // A page has loaded: translate it unasked?
    async loaded(page, { tab, frameId, url }) {
        if (frameId === 0) {
            const { targetLanguage, neverLanguages, neverSites } = await getSettings();
            const language = await sourceLanguage(page);
            if (language && language !== targetLanguage
                && !neverLanguages.includes(language)
                && !findSite(neverSites, hostOf(url))
                && await chrome.permissions.contains(ALL_SITES)) {
                chrome.tabs.sendMessage(tab.id, { type: 'translatePage', isAuto: true }, { frameId: 0 });
                chrome.tabs.sendMessage(tab.id, { type: 'showTranslation' }); // for the pages embedded in it
            }
        } else { // embedded in another page, like most cookie banners: it goes along with that page
            const status = await getStatus(tab.id).catch(() => null);
            if (status?.isComplete && !status.isShowingOriginal) {
                chrome.tabs.sendMessage(tab.id, { type: 'showTranslation' }, { frameId });
            }
        }
        return {};
    },

    // What a page needs to know to be translated. source is '' when unknown, or when the
    // page claims to be in the target language already: some of its text may still not be.
    async page(page) {
        const [settings, language] = await Promise.all([getSettings(), sourceLanguage(page)]);
        const target = settings.targetLanguage;
        const source = language === target ? '' : language;
        return { source, target, parallelRequests: settings.parallelRequests, season: seasonOf(settings) };
    },

    async translate({ texts, source, target }, { tab }) {
        // Browsers stop a background script after 30 idle seconds, even while it
        // waits for a slow model. Calling any extension API restarts that clock.
        const timer = setInterval(() => chrome.runtime.getPlatformInfo(), 10000);
        try {
            return await translate(texts, source, target, tab.incognito);
        } finally {
            clearInterval(timer);
        }
    },

    async stop(_, { tab }) {
        await chrome.tabs.sendMessage(tab.id, { type: 'stop' });
        return {};
    },

    async ignoreSite(_, { tab, url }) {
        const { neverSites } = await getSettings();
        if (!findSite(neverSites, hostOf(url))) await saveSettings({ neverSites: [...neverSites, hostOf(url)] });
        return handlers.stop(_, { tab });
    }
};

chrome.runtime.onMessage.addListener(({ type, ...message }, sender, sendResponse) => {
    handlers[type](message, sender).then(sendResponse, (error) => sendResponse({ error: error.message }));
    return true; // the response comes later
});

// Menus and registered scripts last until the version of the extension changes. Firefox
// does not report a change to a lower version, so look for the scripts of this one.
async function setUp() {
    const id = `content-${chrome.runtime.getManifest().version}`;
    const registered = await chrome.scripting.getRegisteredContentScripts();
    if (registered.some((script) => script.id === id)) return;

    if (chrome.contextMenus) { // not in Firefox for Android
        await chrome.contextMenus.removeAll();
        chrome.contextMenus.create({ id: 'translatePage', title: 'Translate Page', contexts: ['page', 'frame'] });
        chrome.contextMenus.create({ id: 'translateSelection', title: 'Translate Selection', contexts: ['selection'] });
    }
    // For auto-translate. It only runs on sites the extension may access.
    await chrome.scripting.unregisterContentScripts();
    await chrome.scripting.registerContentScripts([{
        id,
        matches: ['*://*/*'],
        js: CONTENT_SCRIPTS,
        allFrames: true,
        matchOriginAsFallback: true // frames without an address of their own
    }]);
}
setUp();

chrome.permissions.onAdded.addListener(async () => {
    // The popup closes to make room for Firefox's permission prompt: bring it back.
    chrome.action.openPopup().catch(() => {});
    // The new access may be to pages embedded in a translated one.
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const status = await getStatus(tab.id).catch(() => null);
    if (status?.isComplete && !status.isShowingOriginal) askTab(tab.id, 'showTranslation');
});

// The keyboard shortcut does what a click on the sun in the popup would do. Firefox for
// Android has no shortcuts.
chrome.commands?.onCommand.addListener(async (command, tab) => {
    const { targetLanguage } = await getSettings();
    const status = await askTab(tab.id, 'status');
    if (!isTranslated(status, targetLanguage)) askTab(tab.id, 'translatePage');
    else askTab(tab.id, status.isShowingOriginal ? 'showTranslation' : 'showOriginal');
});

// A selection is translated only in the page or embedded page it is in.
chrome.contextMenus?.onClicked.addListener(({ menuItemId, frameId }, tab) =>
    askTab(tab.id, menuItemId, menuItemId === 'translateSelection' ? frameId : undefined));
