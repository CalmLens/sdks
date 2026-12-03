class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.39.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.39.0/calmlens-0.39.0-darwin-arm64.tar.gz"
      sha256 "40a6c80a98352053854df85202b5317ca245404114129232243a945838d307e1"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.39.0/calmlens-0.39.0-darwin-x64.tar.gz"
      sha256 "01c8cecde237f1bcbd583dc07f4bb52cd13cb58bb91ad862be29252ae5f1d6ab"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.39.0/calmlens-0.39.0-linux-arm64.tar.gz"
      sha256 "f8f8c4a3293a787698c6db2e4da30abc9b98c983862e1f07466b66f7d20b6b42"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.39.0/calmlens-0.39.0-linux-x64.tar.gz"
      sha256 "19bb613bb4a6aa834e8349b7ac101a2fcc461148573d6125e0efb046a2a51df5"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
