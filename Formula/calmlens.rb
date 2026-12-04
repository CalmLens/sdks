class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.41.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.41.0/calmlens-0.41.0-darwin-arm64.tar.gz"
      sha256 "6b3104816ce6d5ef6e5c91daa0e297afa1b3ff7b84c3876860937a1d043eac6d"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.41.0/calmlens-0.41.0-darwin-x64.tar.gz"
      sha256 "32eb38d2ca1ed0c81955286ffb9ccad6bc67093a22a3bc4398cb1cac5a0078cf"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.41.0/calmlens-0.41.0-linux-arm64.tar.gz"
      sha256 "c60d964eda3d28378c1230dd51dcefceef7c0badffc74f3efa908956a996c32c"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.41.0/calmlens-0.41.0-linux-x64.tar.gz"
      sha256 "45fc8c667ab206e56200f19194bf736f2b6110000282fa274bedb57591061c48"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
