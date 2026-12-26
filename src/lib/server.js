/** The model server: Ollama, llama.cpp, or another with an OpenAI-compatible API. */

import { accessTo } from './settings.js';

// Ollama refuses browser extensions unless this variable of it allows them.
const BLOCKED = 'Blocked by the server. Set OLLAMA_ORIGINS?';

async function request({ serverUrl, apiKey }, path, seconds, body) {
    // 127.0.0.1 because Firefox may try only IPv6 for "localhost", where a server
    // listening on IPv4 refuses it.
    const base = serverUrl.replace(/(\/v1)?\/*$/, '').replace(/\/\/localhost(?=[:/]|$)/, '//127.0.0.1');
    const response = await fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', ...apiKey && { Authorization: `Bearer ${apiKey}` } },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(seconds * 1000)
    }).catch(async (error) => {
        if (error.name === 'TimeoutError') throw new Error('The server took too long to answer.');
        const isAllowed = await chrome.permissions.contains(accessTo(serverUrl));
        if (!isAllowed) throw new Error('The browser does not allow access to the server.');
        // Firefox has a mode, always on in LibreWolf, that tries https only.
        const isForced = 'getBrowserInfo' in chrome.runtime && /^http:\/\/(?!localhost|127\.)/.test(serverUrl);
        throw new Error(`Cannot reach the server.${isForced ? ' Is HTTPS-Only Mode on?' : ''}`);
    });
    if (response.status === 401) throw new Error('The server rejected the API key.');
    if (response.status === 403) throw new Error(BLOCKED);
    if (!response.ok) throw new Error(`Server error (${response.status}): ${await response.text()}`);
    return response.json();
}

// The names of the models that can write text.
async function getModels(settings) {
    const { data } = await request(settings, '/v1/models', 5);
    return data.map(({ id }) => id).filter((id) => !/embed/i.test(id));
}

const chooseModel = (models, { model }) => models.includes(model) ? model : models[0];

export const getModel = async (settings) => chooseModel(await getModels(settings), settings) ?? 'unknown';

// The models of the server and the one in use, if it is ready to translate.
export async function testServer(settings) {
    const models = await getModels(settings);
    if (!models.length) throw new Error('The server has no model yet.');
    // Ollama lets a blocked extension list the models all the same. An empty request
    // tells: any other error than this one is fine.
    await request(settings, '/v1/chat/completions', 5, {}).catch((error) => {
        if (error.message === BLOCKED) throw error;
    });
    return { models, model: chooseModel(models, settings) };
}

let running = 0;
const waiting = [];

// Run a request when fewer than the limit are running.
async function inTurn(limit, send) {
    while (running >= limit) await new Promise((resolve) => waiting.push(resolve));
    running++;
    try {
        return await send();
    } finally {
        running--;
        waiting.shift()?.();
    }
}

export async function complete(settings, model, system, user) {
    const { choices } = await inTurn(settings.parallelRequests, () => request(settings, '/v1/chat/completions', 300, {
        model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: 0,
        // Thinking is much slower, and no better. For llama.cpp and Ollama:
        chat_template_kwargs: { enable_thinking: false },
        reasoning_effort: 'none'
    }));
    return choices[0].message.content ?? '';
}
