export const DEFAULTS = {
    serverUrl: 'http://localhost:11434', // Ollama's; any server with an OpenAI-compatible API will do
    apiKey: '',
    model: '', // empty for the first one the server has
    parallelRequests: 4, // at most this many at once, over all tabs; browsers allow up to 6
    targetLanguage: 'en',
    neverLanguages: [],
    neverSites: [], // hostnames, subdomains included
    showOriginalOnHover: true,
    theme: '', // 'light' or 'dark'; empty follows the system
    season: 'auto' // one of SEASONS; 'auto' follows the calendar
};

export async function getSettings() {
    const { settings } = await chrome.storage.local.get('settings');
    return { ...DEFAULTS, ...settings };
}

export async function saveSettings(changes) {
    const settings = { ...await getSettings(), ...changes };
    await chrome.storage.local.set({ settings });
    return settings;
}

// Auto-translate has no setting of its own: it is on exactly while the user lets
// the extension access all sites, which it needs to see pages as they load.
export const ALL_SITES = { origins: ['<all_urls>'] };

// What the extension needs to reach a server.
export function accessTo(serverUrl) {
    const { protocol, hostname } = new URL(serverUrl);
    return { origins: [`${protocol}//${hostname}/*`] };
}

// The entry of a list of sites that covers this host, if any.
export function findSite(sites, host) {
    return sites.find((site) => host === site || host.endsWith(`.${site}`));
}
