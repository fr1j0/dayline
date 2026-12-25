# TEMPLATE: scripts/render-cask.mjs fills in the version and checksum for fr1j0/homebrew-dayline.
cask "dayline" do
  version "{{version}}"
  sha256 "{{sha256}}"

  url "https://github.com/fr1j0/dayline/releases/download/v#{version}/Dayline_#{version}.zip"
  name "Dayline"
  desc "Menu-bar view of your GitHub Projects work"
  homepage "https://github.com/fr1j0/dayline"

  auto_updates true
  depends_on macos: :ventura

  app "Dayline.app"

  zap trash: [
    "~/Library/Application Support/app.dayline.desktop",
    "~/Library/Caches/app.dayline.desktop",
    "~/Library/LaunchAgents/Dayline.plist",
    "~/Library/WebKit/app.dayline.desktop",
  ]

  caveats <<~EOS
    Dayline is not signed with an Apple Developer ID yet, so macOS blocks it.
    To allow it, run this once after installing:
      xattr -dr com.apple.quarantine "#{appdir}/Dayline.app"
    After that, Dayline offers new versions itself and installs them.
  EOS
end
