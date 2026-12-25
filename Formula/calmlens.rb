class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.65.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.65.0/calmlens-0.65.0-darwin-arm64.tar.gz"
      sha256 "ff9560a937f72b5942a4743a9fd2e2cca72e88e892fa46653cb30bdd69a007ee"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.65.0/calmlens-0.65.0-darwin-x64.tar.gz"
      sha256 "fc0303193121611f7421e79c4b1167624010f7898be2b428a64e61b66592a55b"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.65.0/calmlens-0.65.0-linux-arm64.tar.gz"
      sha256 "5fcf68b13089e792c5535924089b4b7bc711d6ff43ee06aed425166c93334d01"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.65.0/calmlens-0.65.0-linux-x64.tar.gz"
      sha256 "54bd9883f06b21368f7ae97c64fa810776bf48e75ba91cd695194b8e4549174e"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
