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

# Xcode Cloud disables automatic package resolution and the generated project has no Package.resolved,
# so restore the committed one. Refresh it after changing dependencies:
#   cd apps/ios && xcodegen generate && xcodebuild -resolvePackageDependencies -project Vela.xcodeproj -scheme Vela
#   cp Vela.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved ci_scripts/
mkdir -p Vela.xcodeproj/project.xcworkspace/xcshareddata/swiftpm
cp ci_scripts/Package.resolved Vela.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved
