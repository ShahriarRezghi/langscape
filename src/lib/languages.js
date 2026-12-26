const CODES = (
    'af am ar az be bg bn bs ca cs cy da de el en es et eu fa fi fil fr ga gl gu he hi hr hu hy id is it ' +
    'ja jv ka kk km kn ko ky lb lo lt lv mk ml mn mr ms mt my nb ne nl pa pl ps pt ro ru si sk sl so sq sr ' +
    'sv sw ta te tg th tk tr uk ur uz vi xh yo zh zu'
).split(' ');

const names = new Intl.DisplayNames(['en'], { type: 'language' });
export const languageName = (code) => names.of(code);

// [code, name] of every language on offer, sorted by name.
export const LANGUAGES = CODES
    .map((code) => [code, languageName(code)])
    .sort(([, a], [, b]) => a.localeCompare(b));

// "pt-BR" -> "pt", and old codes to current ones ("iw" -> "he"); '' if it is no language.
export function baseLanguage(code) {
    try {
        const { language } = new Intl.Locale(code.trim().split(/[-_]/)[0]);
        if (language === 'no') return 'nb'; // Norwegian, nearly always this form of it
        return /^(und|zxx|mul)$/.test(language) ? '' : language;
    } catch {
        return '';
    }
}

// The language of a text, or '' when that is not certain.
export async function detectLanguage(text) {
    const { isReliable, languages } = await chrome.i18n.detectLanguage(text);
    return isReliable && languages.length ? baseLanguage(languages[0].language) : '';
}
