class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.28.2"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.28.2/calmlens-0.28.2-darwin-arm64.tar.gz"
      sha256 "c2bee8e7e41267398de8e57cab4a4303ed640a1ecde6d045dcfd3233ea236e26"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.28.2/calmlens-0.28.2-darwin-x64.tar.gz"
      sha256 "fe9efc5dcb24c25c90aef1715259181aa07a4b50aae5932aa881b2659f30fcae"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.28.2/calmlens-0.28.2-linux-arm64.tar.gz"
      sha256 "519bd3adff043a299b179237b2a5029138a7e70cdce3b62db2872acf9605ad31"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.28.2/calmlens-0.28.2-linux-x64.tar.gz"
      sha256 "7ab6e2c7f53573e8aa0a7b4967e7d8f0142f54631117e172ba8fc8f0eca71505"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
