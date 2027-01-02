/**
 * What the extension itself shows on the page: the status pill, and the tip with the
 * original of a text.
 *
 * The pill is in the corner of the page: progress with a Stop button while
 * translating, then a short message. Its icon is a small landscape in the colors
 * of the season, where the sun rises with the progress. All of it lives in a shadow
 * root, out of reach of the page's styles.
 */

const PILL_CSS = `
    .pill {
        all: initial; direction: ltr;
        position: fixed; right: 20px; bottom: 20px; z-index: 2147483647;
        display: flex; align-items: center; gap: 14px; max-width: min(460px, 100vw - 40px); height: 56px; padding: 0 20px 0 6px;
        box-sizing: border-box;
        font: 600 15px/1.3 system-ui, sans-serif; color: #fff; background: var(--pill);
        border-radius: 28px; box-shadow: 0 6px 20px #0004;
        transition: opacity 0.2s, transform 0.2s;
    }
    .pill[data-state=hidden] { opacity: 0; transform: translateY(8px); pointer-events: none; }

    .spring { --pill: #8c2a50; --link: #ffd0de; --sky: #ffdbe6; --sun: #ff8a63; --hill: #86c79b; --ground: #fffafa; }
    .summer { --pill: #0b4c6c; --link: #ffe28a; --sky: #8fd8f5; --sun: #ffd02f; --hill: #37a06a; --ground: #fffceb; }
    .autumn { --pill: #7a3018; --link: #ffd596; --sky: #fbd79b; --sun: #ea5f33; --hill: #c97a3d; --ground: #fff8ec; }
    .winter { --pill: #174a61; --link: #bfe4f5; --sky: #b5dbea; --sun: #f4683c; --hill: #7fa9c3; --ground: #fff; }

    .scene { position: relative; flex: none; width: 44px; height: 44px; overflow: hidden; background: var(--sky); border-radius: 50%; }
    .scene * { position: absolute; border-radius: 50%; }
    .sun { left: 9px; top: 6px; width: 26px; height: 26px; background: var(--sun); transition: transform 0.4s; }
    .hill { left: -10px; top: 27px; width: 44px; height: 40px; background: var(--hill); }
    .ground { left: -8px; top: 34px; width: 60px; height: 40px; background: var(--ground); }
    [data-state=error] .sun { background: #8f8f98; }

    .message { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    button { flex: none; padding: 8px 0; border: 0; cursor: pointer; font: inherit; color: var(--link); background: none; }
    button:hover { text-decoration: underline; }

    .tip {
        all: initial; position: fixed; z-index: 2147483647; max-width: min(420px, 100vw - 16px); padding: 10px 14px; box-sizing: border-box;
        overflow-wrap: anywhere; pointer-events: none;
        font: 15px/1.45 system-ui, sans-serif; color: #fff; background: var(--pill);
        border-radius: 14px; box-shadow: 0 6px 20px #0004;
    }
    [hidden], .pill:not([data-state=progress]) button { display: none; }`;

function createPill({ isQuiet, onStop, onIgnoreSite }) {
    const host = document.createElement('div');
    host.translate = false;
    const root = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet(); // a <style> would be subject to the page's security policy
    sheet.replaceSync(PILL_CSS);
    root.adoptedStyleSheets = [sheet];

    const create = (tag, className, ...children) => {
        const element = document.createElement(tag);
        element.className = className;
        element.append(...children);
        return element;
    };
    const sun = create('span', 'sun');
    const scene = create('span', 'scene', sun, create('span', 'hill'), create('span', 'ground'));
    const label = create('span', 'message');
    const ignoreButton = create('button', 'ignore', 'Ignore site');
    const stopButton = create('button', 'stop', 'Stop');
    const status = create('div', 'pill', scene, label, ignoreButton, stopButton);
    const tip = create('div', 'tip');
    const themed = create('div', 'summer', status, tip);
    status.dataset.state = 'hidden';
    tip.hidden = true;
    tip.dir = 'auto';
    ignoreButton.onclick = onIgnoreSite;
    stopButton.onclick = onStop;
    root.append(themed);
    let hideTimer;

    function show(state, message, percent) {
        if (isQuiet) return;
        if (!host.isConnected) document.documentElement.append(host);
        clearTimeout(hideTimer);
        status.dataset.state = state;
        label.textContent = message;
        sun.style.transform = `translateY(${25 - percent / 4}px)`;
    }

    return {
        // A text next to the mouse, above it if there is no room below; '' hides it.
        tip(text, x = 0, y = 0) {
            tip.hidden = !text;
            if (!text) return;
            if (!host.isConnected) document.documentElement.append(host);
            tip.textContent = text;
            tip.style.left = tip.style.top = 0; // its full width, to measure it
            const { width, height } = tip.getBoundingClientRect();
            tip.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
            tip.style.top = `${y + 20 + height < innerHeight ? y + 20 : Math.max(8, y - height - 12)}px`;
        },
        setSeason(season) {
            themed.className = season;
        },
        progress(percent, canIgnoreSite) {
            show('progress', `${percent}%`, percent);
            ignoreButton.hidden = !canIgnoreSite;
        },
        // A message that hides itself after a few seconds.
        message(message, isError = false) {
            show(isError ? 'error' : 'done', message, isError ? 20 : 100);
            hideTimer = setTimeout(() => { status.dataset.state = 'hidden'; }, isError ? 4000 : 2500);
        }
    };
}
