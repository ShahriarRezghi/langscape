# <img src="src/icons/icon.svg" width="36" align="top" alt=""> Langscape

Langscape (*language* + *landscape*) is a small browser extension that translates web pages with a language model running on your own computer or server, with [Ollama](https://ollama.com), [llama.cpp](https://github.com/ggml-org/llama.cpp) or anything else that has an OpenAI-compatible API.

This plugin is inspired by [offline-browser-translate](https://github.com/Eldoprano/offline-browser-translate). At first I developed it for myself, but then I thought sharing it is better.

![The popup in all four seasons, light and dark](assets/seasons.gif)

## Features

- Translates what is on screen first, and the rest as you scroll
- Keeps links and formatting, and handles cookie popups and other embedded pages
- Can translate foreign pages by itself, except for the languages and sites you choose
- Shows the original when you rest the mouse, or a finger, on a translated text
- <kbd>Alt</kbd>+<kbd>L</kbd> translates the page, then switches between original and translation
- Has a popup that follows the seasons
- Works in Firefox for Android too

Page text is only sent to the server you set. Translations are cached in your browser, and you can clear them at any time. Text from private windows is not kept. See the [privacy policy](PRIVACY.md).

## Install

You need a running model server.

- **Ollama** has to be told to accept browser extensions. Set this environment variable where Ollama runs, and restart it ([how to](https://docs.ollama.com/faq)):

  ```sh
  OLLAMA_ORIGINS=chrome-extension://*,moz-extension://*
  ```

  If you have several models, choose one in the *Server* tab.
- **llama.cpp**: `llama-server -m model.gguf --port 11434`

Then download the extension from the [releases page](../../releases), or run `./build.sh` to package it yourself.

- **Firefox** (142 or newer): download the `.xpi`. The extension is not signed, so first set `xpinstall.signatures.required` to `false` in `about:config`. Regular Firefox ignores this setting; use Developer Edition or ESR. Then open `about:addons`, choose *Install Add-on From File* in the gear menu, and pick the file.
- **Chrome, Chromium** (126 or newer): download the `.zip` and unpack it. Open `chrome://extensions`, turn on *Developer mode*, click *Load unpacked* and pick the unpacked folder.

Click the extension's icon, open the *Server* tab, check the address and API key of your server, and press *Save & Test*.

**Firefox cannot reach a server on another machine?** If HTTPS-Only Mode is on, it blocks plain `http://` addresses. Add the server under *Settings → Privacy & Security → HTTPS-Only Mode → Manage Exceptions*.

## License

[BSD 3-Clause](LICENSE). The popup uses the [Figtree](https://github.com/erikdkennedy/figtree) font, under the [SIL Open Font License](https://openfontlicense.org).
