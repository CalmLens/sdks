class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.53.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.1/calmlens-0.53.1-darwin-arm64.tar.gz"
      sha256 "64de0268fe4ca2b48bfb82c5b2fc7b1526d7d7d8cedd53f53fd477a00f59a539"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.1/calmlens-0.53.1-darwin-x64.tar.gz"
      sha256 "2efe1a0e3b9e59d32592735eba2cb778b4da4aea0a8d6436cd7d7499d13e1553"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.1/calmlens-0.53.1-linux-arm64.tar.gz"
      sha256 "d59c900c23c6125d493ea83835e9095e5dc5656b5723e20058b9bb19ae797841"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.1/calmlens-0.53.1-linux-x64.tar.gz"
      sha256 "181c4b9c46de85213b6fe384e6bb1039d219cccf188858c4b92fd2f75e7ba686"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
