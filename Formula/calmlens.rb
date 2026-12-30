class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.80.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.0/calmlens-0.80.0-darwin-arm64.tar.gz"
      sha256 "a59efa89b137c75fda5fdc792ad90cd5e64614b884b78fc8a470dc9a90312f53"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.0/calmlens-0.80.0-darwin-x64.tar.gz"
      sha256 "8636753ff8ca43ae4a56f5d9d14e0f6f76f1a37220a4450e7c9daf9645a6133f"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.0/calmlens-0.80.0-linux-arm64.tar.gz"
      sha256 "bf92ff60684f3cffa270a872494beecfef8656c4e7f07d9e975c13333ebf57b8"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.0/calmlens-0.80.0-linux-x64.tar.gz"
      sha256 "c0e5617319047805ba6e3ae0b19f76a7504764b4245425b60516695d60b438a8"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
