class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.60.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.1/calmlens-0.60.1-darwin-arm64.tar.gz"
      sha256 "2b2f9cac688daf7fa301a51babc8c437ea5388698239cfbf862ee28ef2ebf373"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.1/calmlens-0.60.1-darwin-x64.tar.gz"
      sha256 "6ec6cb3af713ce7d47b085901eb0f8cc4bff18a37de87ff563637a273d88252d"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.1/calmlens-0.60.1-linux-arm64.tar.gz"
      sha256 "a4bf383f07c6213cd88ef3e2c731003cd18eaecf4ddf32accc2929c721deabf1"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.1/calmlens-0.60.1-linux-x64.tar.gz"
      sha256 "b838b238dc0ac9a13f89b52cbc8dc1b2c3141c0871fe257f3020f06dabb9012e"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
