class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.31.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.31.0/calmlens-0.31.0-darwin-arm64.tar.gz"
      sha256 "3e60c97ef05312d6b85b9e05c7f3f3a73a7ed2210748844f6a497b3ef9118d0f"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.31.0/calmlens-0.31.0-darwin-x64.tar.gz"
      sha256 "08c7899a814651b96076e1c1bad3f00a231f11669448dbee3b15269c8d5a0318"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.31.0/calmlens-0.31.0-linux-arm64.tar.gz"
      sha256 "a61e1decb0c547b6a06803b5f5bf08464be779837e024357c9155fb644377716"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.31.0/calmlens-0.31.0-linux-x64.tar.gz"
      sha256 "c64587a9466ed9a5b01a92f867b8718aae51dd2daa93f8a20ee867caf13591b6"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
