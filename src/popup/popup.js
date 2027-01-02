import * as cache from '../lib/cache.js';
import { languageName, LANGUAGES } from '../lib/languages.js';
import { seasonOf } from '../lib/seasons.js';
import { testServer } from '../lib/server.js';
import { accessTo, ALL_SITES, DEFAULTS, findSite, getSettings, saveSettings } from '../lib/settings.js';
import { askTab, getStatus, isTranslated } from '../lib/tabs.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;

let settings = await getSettings();
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const { protocol, hostname: host } = URL.parse(tab.url) ?? {}; // unknown on pages the extension may not access
const commands = await chrome.commands?.getAll() ?? []; // Firefox for Android has none
const shortcut = commands.find(({ name }) => name === 'translate')?.shortcut ?? '';

// Firefox for Android shows the popup as a page that fills the screen; Chrome opens a small
// window there, as on the desktop. On a phone, scale the page to the width; on anything
// wider it stays a column in the middle.
const isFirefox = 'getBrowserInfo' in chrome.runtime;
if (isFirefox && (await chrome.runtime.getPlatformInfo()).os === 'android') {
    const fitScreen = () => {
        const { clientWidth, clientHeight } = root;
        const zoom = clientWidth < 500 ? clientWidth / 340 : 1;
        document.body.style.zoom = zoom;
        root.style.setProperty('--extra', `${Math.max(0, Math.floor(clientHeight / zoom) - 520)}px`);
    };
    window.onresize = fitScreen;
    fitScreen();
}

async function save(changes) {
    settings = await saveSettings(changes);
    render();
}

function toast(message, isError = false) {
    $('toast').textContent = message;
    $('toast').className = isError ? 'show error' : 'show';
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => $('toast').classList.remove('show'), 2500);
}

function openTab(name) {
    root.dataset.tab = name;
    for (const button of document.querySelectorAll('nav button')) button.ariaCurrent = button.value === name;
    renderCacheCount();
}

for (const button of document.querySelectorAll('nav button')) button.onclick = () => openTab(button.value);

function render() {
    root.style.colorScheme = settings.theme;
    root.dataset.season = seasonOf(settings);
    for (const button of $('seasons').children) button.ariaPressed = button.value === settings.season;
    $('targetLanguage').value = settings.targetLanguage;
    $('targetName').textContent = languageName(settings.targetLanguage);
    renderSun();
    renderChips('neverLanguages', languageName);
    renderChips('neverSites');
    renderThisSite();
    $('showOriginalOnHover').checked = settings.showOriginalOnHover;
}

// ===== The page tab =====

let isOffline = false;
let page = { percent: null }; // the status of the content script, if the page has one
let blocked = [];             // embedded sites the extension has no access to

// What the sun shows, and what a click on it does.
function sunState() {
    const { percent, hasTranslations, isComplete, isShowingOriginal, target } = page;
    if (percent !== null) return { progress: 0.2 + percent / 125, label: `${percent}%`, action: 'Stop', run: stop };
    if (isTranslated(page, settings.targetLanguage)) {
        const [label, action] = isShowingOriginal ? ['Original', 'Show translation'] : ['Translated', 'Show original'];
        return { progress: 1, label, action, run: toggle };
    }
    if (isOffline) return { progress: 0.4, label: 'Offline', action: 'Check the server', run: () => openTab('server') };
    if (hasTranslations) { // stopped, only a selection, or in another language than the one chosen now
        const label = isComplete ? `In ${languageName(target)}` : 'Partly done';
        return { progress: 0.7, label, action: 'Translate page', run: translate, canToggle: true };
    }
    return { progress: 0, label: '', action: 'Translate page', run: translate };
}

function renderSun() {
    const { progress, label, action, run, canToggle } = sunState();
    $('sun').style.setProperty('--progress', progress);
    $('sunLabel').textContent = label;
    $('sunBtn').textContent = action;
    $('sunBtn').onclick = run;
    $('sunBtn').title = shortcut;
    $('toggleBtn').hidden = !canToggle;
    $('embeddedBtn').hidden = !blocked.length || label !== 'Translated';
    $('embeddedBtn').title = blocked.join('\n');
    $('page').classList.toggle('translating', run === stop);
    $('page').classList.toggle('offline', label === 'Offline');
}

async function refreshPage() {
    page = await getStatus(tab.id).catch(() => page);
    const areAllowed = await Promise.all((page.embedded ?? []).map((url) => chrome.permissions.contains(accessTo(url))));
    blocked = (page.embedded ?? []).filter((_, i) => !areAllowed[i]);
    renderSun();
}

function translate() {
    page = { percent: 0 };
    renderSun();
    askTab(tab.id, 'translatePage').catch(() => {
        page = { percent: null };
        renderSun();
        toast('This page cannot be translated', true);
    });
}

const stop = () => askTab(tab.id, 'stop').then(refreshPage);
const toggle = () => askTab(tab.id, page.isShowingOriginal ? 'showTranslation' : 'showOriginal').then(refreshPage);
$('toggleBtn').onclick = toggle;
// background.js translates them once access is given
$('embeddedBtn').onclick = () => requestPermission({ origins: blocked.flatMap((url) => accessTo(url).origins) });

$('targetLanguage').onchange = (event) => save({ targetLanguage: event.target.value });

$('themeBtn').onclick = () => {
    const theme = settings.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    save({ theme: theme === 'dark' ? 'light' : 'dark' });
};

for (const button of $('seasons').children) button.onclick = () => save({ season: button.value });

// ===== The auto tab =====

// The entries of a list setting, each with a button to remove it.
function renderChips(key, nameOf = (entry) => entry) {
    $(key).replaceChildren(...settings[key].map((entry) => Object.assign(document.createElement('button'), {
        className: 'chip',
        textContent: `${nameOf(entry)} ×`,
        title: 'Remove',
        onclick: () => removeEntry(key, entry)
    })));
}

const removeEntry = (key, entry) => save({ [key]: settings[key].filter((other) => other !== entry) });

function addEntry(key, entry) {
    if (settings[key].includes(entry)) toast('Already in the list', true);
    else save({ [key]: [...settings[key], entry] });
}

async function renderAutoTranslate() {
    const isOn = await chrome.permissions.contains(ALL_SITES);
    $('autoTranslate').checked = isOn;
    $('neverLists').hidden = !isOn;
}

// Ask for a permission. Firefox shows its prompt behind the popup, so there the popup
// closes for it, once everything is saved; background.js opens it again, on the same
// tab. In Chrome closing it could cancel the request.
function requestPermission(permission, saved) {
    const request = chrome.permissions.request(permission); // first, while this counts as a click
    Promise.all([chrome.permissions.contains(permission), saved]).then(async ([isGranted]) => {
        if (!isFirefox || isGranted) return;
        await chrome.storage.session.set({ popupTab: root.dataset.tab });
        window.close();
    });
    return request.catch(() => false);
}

$('autoTranslate').onchange = async (event) => {
    const isOn = event.target.checked;
    const isDone = await (isOn ? requestPermission(ALL_SITES) : chrome.permissions.remove(ALL_SITES));
    if (!isDone) toast('Permission denied', true);
    else toast(isOn ? 'Auto-translate on. Reload pages to start' : 'Auto-translate off');
    renderAutoTranslate();
};

$('addLanguage').onchange = (event) => {
    addEntry('neverLanguages', event.target.value);
    event.target.value = '';
};

$('addSite').onchange = (event) => {
    const text = event.target.value.trim();
    if (!text) return;
    const site = URL.parse(text.includes('://') ? text : `http://${text}`)?.hostname;
    if (!site) return toast('Enter a site like example.com', true);
    event.target.value = '';
    addEntry('neverSites', site);
};

function renderThisSite() {
    const entry = findSite(settings.neverSites, host ?? '');
    $('thisSite').hidden = !/^https?:$/.test(protocol);
    $('thisHost').textContent = host;
    $('thisSiteBtn').textContent = entry ? 'Translate again' : 'Never translate';
    $('thisSiteBtn').onclick = () =>
        entry ? removeEntry('neverSites', entry) : addEntry('neverSites', host);
}

$('showOriginalOnHover').onchange = (event) => save({ showOriginalOnHover: event.target.checked });

// ===== The server tab =====

// Apart from the rest, not to undo what the user is typing there.
function renderServerForm() {
    for (const key of ['serverUrl', 'apiKey', 'parallelRequests']) $('serverForm')[key].value = settings[key];
}

async function renderCacheCount() {
    $('cacheCount').textContent = (await cache.count()).toLocaleString();
}

$('serverForm').onsubmit = async (event) => {
    event.preventDefault();
    const serverUrl = event.target.serverUrl.value.trim() || DEFAULTS.serverUrl;
    const apiKey = event.target.apiKey.value.trim();
    const parallelRequests = Number(event.target.parallelRequests.value);
    if (!/^https?:$/.test(URL.parse(serverUrl)?.protocol)) return toast('Enter a URL like http://localhost:11434', true);
    const saved = save({ serverUrl, apiKey, parallelRequests });
    const isAllowed = await requestPermission(accessTo(serverUrl), saved);
    if (!isAllowed) toast('Permission for that server was denied', true);
    await saved;
    renderServerForm();
    checkServer();
};

async function checkServer() {
    showServer('', 'Checking…', '');
    try {
        const { models, model } = await testServer(settings);
        isOffline = false;
        showServer('ok', 'Ready', model, models);
    } catch (error) {
        isOffline = true;
        showServer('error', 'Offline', error.message);
    }
    renderSun();
}

function showServer(state, label, message, models = []) {
    $('serverStatus').className = `status ${state}`;
    $('serverStatus').textContent = label;
    $('serverForm').className = state;
    $('serverForm').classList.toggle('rejected', /API key/.test(message));
    $('serverState').textContent = { ok: '✓ Connected', error: '✕ Disconnected' }[state] ?? label;
    $('serverMessage').textContent = $('serverMessage').title = message;
    const picker = $('serverForm').model;
    picker.replaceChildren(...models.map((model) => new Option(model)));
    picker.value = message;
    $('model').classList.toggle('choice', models.length > 1);
}

$('serverForm').model.onchange = async (event) => {
    await save({ model: event.target.value });
    checkServer();
};

$('clearCacheBtn').onclick = async () => {
    await cache.clear();
    renderCacheCount();
    toast('Cache cleared');
};

$('resetBtn').onclick = async () => {
    await chrome.permissions.remove(ALL_SITES);
    await save(DEFAULTS);
    renderServerForm();
    renderAutoTranslate();
    checkServer();
    toast('Settings reset');
};

// ===== When the popup opens =====

for (const select of [$('targetLanguage'), $('addLanguage')]) {
    select.append(...LANGUAGES.map(([code, name]) => new Option(name, code)));
}
$('addLanguage').value = '';

// Every star twinkles at its own pace.
for (let i = 0; i < 16; i++) {
    const star = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    star.setAttribute('cx', 8 + 21 * i + 9 * Math.random()); // spread over the width
    star.setAttribute('cy', 100 + 150 * Math.random());
    star.setAttribute('r', 0.8 + 0.8 * Math.random());
    star.style.animationDuration = `${2 + 4 * Math.random()}s`;
    star.style.animationDelay = `${-6 * Math.random()}s`;
    $('stars').append(star);
}

for (let count = 1; count <= 6; count++) {
    const label = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'parallelRequests', value: count });
    label.append(input, count);
    $('parallelRequests').append(label);
}

const { popupTab = 'page' } = await chrome.storage.session.get('popupTab');
chrome.storage.session.remove('popupTab');
openTab(popupTab);
render();
renderServerForm();
renderAutoTranslate();
checkServer();
await refreshPage();
setInterval(refreshPage, 300);
