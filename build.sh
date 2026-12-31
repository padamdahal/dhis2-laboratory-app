#!/bin/bash
set -e

echo "Cleaning previous bundle from public/..."
rm -f public/laboratory-app.zip

echo "Building DHIS2 React app (production)..."
NODE_ENV=production npm run build

FOLDER="dist"
OUTPUT="../build/laboratory-app.zip"

if [ -d "$FOLDER" ]; then
    # Exclude AI Studio scratch uploads from the DHIS2 app bundle
    rm -rf "$FOLDER/assets/aistudio"
    rm -f "$FOLDER/laboratory-app.zip"

    # Provide order.html entrypoint alongside index.html for DHIS2 App Management static hosting
    cp "$FOLDER/index.html" "$FOLDER/order.html"

    echo "Zipping contents of $FOLDER..."
    mkdir -p "$(dirname "$FOLDER/$OUTPUT")"
    rm -f "$FOLDER/$OUTPUT"
    (
        cd "$FOLDER"
        if command -v zip >/dev/null 2>&1; then
            zip -r "$OUTPUT" .
        elif command -v python3 >/dev/null 2>&1; then
            python3 -c '
import os, sys, zipfile
out = sys.argv[1]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk("."):
        for f in sorted(files):
            full = os.path.join(root, f)
            zf.write(full, os.path.relpath(full, "."))
' "$OUTPUT"
        else
            echo "Error: Neither zip nor python3 is installed."
            exit 1
        fi
    )
    mkdir -p public
    cp "$FOLDER/$OUTPUT" public/laboratory-app.zip
    echo "Done! DHIS2 bundle created: build/laboratory-app.zip and copied to public/laboratory-app.zip."
else
    echo "Error: Folder $FOLDER does not exist."
    exit 1
fi