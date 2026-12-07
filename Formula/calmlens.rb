class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.47.4"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.4/calmlens-0.47.4-darwin-arm64.tar.gz"
      sha256 "2907ee86adab5137d50295a4a2eb12fb2b773563b9773dd63d44d64e88d39c3c"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.4/calmlens-0.47.4-darwin-x64.tar.gz"
      sha256 "b11bd7360286a88d1c094e4d917c08b688319789bf1926c497b115e7e98b1f34"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.4/calmlens-0.47.4-linux-arm64.tar.gz"
      sha256 "9e5712ca41a980111c055be575e6f386f9808812c784687ca8b79ef64e73de58"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.4/calmlens-0.47.4-linux-x64.tar.gz"
      sha256 "74c41597929f392aa96b78a994f62a6d6c8f3f843d5137154649d6e35699c662"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
