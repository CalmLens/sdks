class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.38.2"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.2/calmlens-0.38.2-darwin-arm64.tar.gz"
      sha256 "86d84c9b8985e30add576dca2e1d14f60e57ebcba1a361a0acd5fa248837e3b2"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.2/calmlens-0.38.2-darwin-x64.tar.gz"
      sha256 "e0f646067d5b8737c8a5fb9e256d57da8299de55d1dad30b30206685600ffa25"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.2/calmlens-0.38.2-linux-arm64.tar.gz"
      sha256 "ae37c6c4d2b2d0bdcc0fde87fb45c7d3b2a4ad330db6035c15318186b85c9104"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.2/calmlens-0.38.2-linux-x64.tar.gz"
      sha256 "74d92ab147a5f134cc9c2bcc1a9a11024537fd033aa2f215327dcc0cd4db6b95"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
