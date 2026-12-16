class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.61.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.61.0/calmlens-0.61.0-darwin-arm64.tar.gz"
      sha256 "a5ba678d8718e68898ae93bfe387e12f971827966e8d6e7ebbadf53db223aa2a"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.61.0/calmlens-0.61.0-darwin-x64.tar.gz"
      sha256 "7e2534d09b6975a52fffa8f780e5ed1f7451eb78d122ca74f09e69a5789afdd8"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.61.0/calmlens-0.61.0-linux-arm64.tar.gz"
      sha256 "c636cb42410035e3445f030c795e25f3cd8b6ff3879687f4172fa45c3e0f1489"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.61.0/calmlens-0.61.0-linux-x64.tar.gz"
      sha256 "20f87411fd4c1c13fd63fb877e9eaecb965aeda47a85334c422bebd9596d8fb9"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
