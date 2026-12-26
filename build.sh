#!/bin/bash
# Package src/ and the license for Firefox (.xpi) and Chrome (.zip); the contents are the same.
#
# Firefox: about:addons -> gear -> "Install Add-on From File..." (unsigned, so it
#          needs xpinstall.signatures.required = false in about:config).
# Chrome:  chrome://extensions -> Developer mode -> "Load unpacked" -> src/.
#          The .zip is for the Chrome Web Store.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

version=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' src/manifest.json)
package="$PWD/dist/langscape-$version"

mkdir -p dist
rm -f "$package".{xpi,zip}
(cd src && zip -qrX "$package.zip" .)
zip -qX "$package.zip" LICENSE
cp "$package".{zip,xpi}
echo "Built $package.xpi and .zip"
