class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.45.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.45.0/calmlens-0.45.0-darwin-arm64.tar.gz"
      sha256 "f307765f8280b236eb22c32497d772bac3b59447a6e2f15dac18137bd27b54d6"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.45.0/calmlens-0.45.0-darwin-x64.tar.gz"
      sha256 "a55b57439f2f8cf93a66f5c49c906c833ef533cdabbf25a672edf065807d35e5"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.45.0/calmlens-0.45.0-linux-arm64.tar.gz"
      sha256 "68202d64d9fbf994ab5a61677bb603a5985b1cc620626d070d0a7fc474b85d25"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.45.0/calmlens-0.45.0-linux-x64.tar.gz"
      sha256 "da4bb85ba3319f5dfcb57445628f9fe684911a4841ee7e6c4c23adba1ee8b8ff"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
