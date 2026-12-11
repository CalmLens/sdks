class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.48.2"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.2/calmlens-0.48.2-darwin-arm64.tar.gz"
      sha256 "8c985b8591ea5ff12ff70cdf65e1ea64c458a6268520eeeac65674eb82118c86"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.2/calmlens-0.48.2-darwin-x64.tar.gz"
      sha256 "ea290e66115188bcfd714f71606801f084197e4593ea6d51a4f0bee124da4b52"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.2/calmlens-0.48.2-linux-arm64.tar.gz"
      sha256 "0355380f5d56b922540c7c469d6e1a2c376342562e44f095b6faf6979e6bfc21"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.2/calmlens-0.48.2-linux-x64.tar.gz"
      sha256 "75733743a7500f3d98e82a25419153ef04db58f78a0a16f4faf726e44d6c4bf7"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
