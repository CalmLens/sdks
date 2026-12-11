class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.48.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.1/calmlens-0.48.1-darwin-arm64.tar.gz"
      sha256 "55e725452c809a1b9e0c1f8daf331bf472f8eb7efb2eb767a4a39cbed1a0b983"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.1/calmlens-0.48.1-darwin-x64.tar.gz"
      sha256 "f7c31d348f0fc7b39db5bbe8ed07a97c90c727359be372ccf650c9f3c61a9789"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.1/calmlens-0.48.1-linux-arm64.tar.gz"
      sha256 "dbe4a53501d72bcfbb1c84f789b12e2a84ad2110c69af086bf1d56541944b60c"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.1/calmlens-0.48.1-linux-x64.tar.gz"
      sha256 "9bad287d22a629c7469d9b53a4b7bf0227abf29f14589f2d9926195762d001de"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
