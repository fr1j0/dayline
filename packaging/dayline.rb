# TEMPLATE: scripts/render-cask.mjs fills in the version and checksum for fr1j0/homebrew-dayline.
cask "dayline" do
  version "{{version}}"
  sha256 "{{sha256}}"

  url "https://github.com/fr1j0/dayline/releases/download/v#{version}/Dayline_#{version}.zip"
  name "Dayline"
  desc "Menu-bar view of your GitHub Projects work"
  homepage "https://github.com/fr1j0/dayline"

  depends_on macos: :ventura

  # Dayline updates itself from inside the app, so `brew upgrade` leaves it alone.
  auto_updates true

  app "Dayline.app"

  zap trash: [
    "~/Library/Application Support/app.dayline.desktop",
    "~/Library/Caches/app.dayline.desktop",
    "~/Library/WebKit/app.dayline.desktop",
  ]

  caveats <<~EOS
    Dayline is not signed with an Apple Developer ID yet, so macOS blocks it.
    To allow it, run this after each install or upgrade:
      xattr -dr com.apple.quarantine "#{appdir}/Dayline.app"
  EOS
end
