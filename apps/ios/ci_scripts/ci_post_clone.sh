#!/bin/sh
# Xcode Cloud post-clone: generate the gitignored Xcode project and inject Firebase config.
set -e
cd "$CI_PRIMARY_REPOSITORY_PATH/apps/ios"

brew install xcodegen
xcodegen generate

# Optional: set GOOGLE_SERVICE_INFO_PLIST_BASE64 as a secret env var in the Xcode Cloud workflow
# (base64 -i GoogleService-Info.plist | pbcopy). Without it the app runs IC-only.
if [ -n "$GOOGLE_SERVICE_INFO_PLIST_BASE64" ]; then
  echo "$GOOGLE_SERVICE_INFO_PLIST_BASE64" | base64 --decode > GoogleService-Info.plist
fi

# Xcode Cloud disables automatic package resolution and the project is generated (no Package.resolved
# in git), so resolve packages here to create it.
xcodebuild -resolvePackageDependencies -project Vela.xcodeproj -scheme Vela
