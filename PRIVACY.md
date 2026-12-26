# Langscape privacy policy

*Last updated: 26 December 2026*

Langscape translates web pages with a language model on a server that you choose. Its developer runs no server and receives no data from the extension.

## What is sent, and where

When a page is translated, its text is sent to the server set in the *Server* tab. By default this is Ollama on your own computer (`http://localhost:11434`). If you set an API key, it is sent to that server too. Page addresses are never sent.

Pages are translated when you ask for it, or as they load if you turn on *Auto-translate*. Auto-translate is off by default, and you can exclude languages and sites.

If you use a server that somebody else runs, their privacy policy applies to the text they receive. If the address of your server starts with `http://` rather than `https://`, the text travels unencrypted between your browser and that server. This does not matter on your own computer, but it can on a network you do not trust.

## What is stored in your browser

- **Translations**, together with the original text, so that a page you visit again does not have to be translated twice. *Clear* in the *Server* tab deletes them. Text from private or incognito windows is not stored.
- **Your settings**, including the address and API key of your server and the sites you chose never to translate. *Reset settings* deletes them.

This stays on your device until you delete it or remove the extension.

## What Langscape does not do

It has no analytics, advertising or tracking. It does not sell your data, or share it with anyone other than the server you chose.

The use of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

## Changes and questions

Changes to this policy will be published on this page. For questions, use the support link on the page of Langscape in the extension store.
