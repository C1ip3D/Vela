#!/bin/sh
# Xcode Cloud post-clone: generate the gitignored Xcode project and inject Firebase config.
set -e
cd "$CI_PRIMARY_REPOSITORY_PATH/apps/ios"

brew install xcodegen

# Use Xcode Cloud's build counter as the build number so every upload is unique.
if [ -n "$CI_BUILD_NUMBER" ]; then
  sed -i '' "s/CURRENT_PROJECT_VERSION: \".*\"/CURRENT_PROJECT_VERSION: \"$CI_BUILD_NUMBER\"/" project.yml
fi
xcodegen generate

# Optional: set GOOGLE_SERVICE_INFO_PLIST_BASE64 as a secret env var in the Xcode Cloud workflow
# (base64 -i GoogleService-Info.plist | pbcopy). Without it the app runs IC-only.
if [ -n "$GOOGLE_SERVICE_INFO_PLIST_BASE64" ]; then
  echo "$GOOGLE_SERVICE_INFO_PLIST_BASE64" | base64 --decode > GoogleService-Info.plist
fi

# Xcode Cloud disables automatic package resolution and the generated project has no Package.resolved,
# so restore the committed one. Refresh it after changing dependencies:
#   npm run ios:deps  (from the repo root), then commit ci_scripts/Package.resolved
mkdir -p Vela.xcodeproj/project.xcworkspace/xcshareddata/swiftpm
cp ci_scripts/Package.resolved Vela.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved
