class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.80.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.1/calmlens-0.80.1-darwin-arm64.tar.gz"
      sha256 "076105a5f7480b8e1b6b6ebd28791ffa1cc6c227bc312ba1ab6d46b36d4f0ae6"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.1/calmlens-0.80.1-darwin-x64.tar.gz"
      sha256 "bf1761633c731376a9d000bd413e52954c07bbfa3b2f34246ddf2ce03a484fea"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.1/calmlens-0.80.1-linux-arm64.tar.gz"
      sha256 "6bf49e4ffd98e40afb29e812f18cafbd450a32d065d7fa00a69852032bcfbabc"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.1/calmlens-0.80.1-linux-x64.tar.gz"
      sha256 "1ddf1b03180d8df2ab1528bee6ec803099f097fc6e50deb6646d5a5c116ac828"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
