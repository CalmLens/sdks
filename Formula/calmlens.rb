class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.38.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.1/calmlens-0.38.1-darwin-arm64.tar.gz"
      sha256 "525091c3ef215e6afe3e38ffb147c30ca4312cc2b7c69b756d0a935c5da68b86"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.1/calmlens-0.38.1-darwin-x64.tar.gz"
      sha256 "64a07d3801d6ffc8844c7002739446d5409b89c53c3af3d93c02ca093967ed5f"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.1/calmlens-0.38.1-linux-arm64.tar.gz"
      sha256 "d960c03951b1ebe88c2e6e0edd6ece045edaa78e5478af6ecd9d2304571ee0a3"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.1/calmlens-0.38.1-linux-x64.tar.gz"
      sha256 "cbae2622ba493ac8ad25dde0573f6936ad971eaefc5d9a12e3d6de4209a298c2"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
