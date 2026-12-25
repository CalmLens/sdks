class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.71.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.71.0/calmlens-0.71.0-darwin-arm64.tar.gz"
      sha256 "c8f4d91689996b70ff2dd3189f4afdde30e3a45b44e6f12dfad00fddda9d5f9b"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.71.0/calmlens-0.71.0-darwin-x64.tar.gz"
      sha256 "8bd985912c1cf5f0b4b877889f92c403d58772bac2546c69c86884911f4b1635"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.71.0/calmlens-0.71.0-linux-arm64.tar.gz"
      sha256 "6aecdee60eb3639889bc361d59c3c94fd0912be70ad924915071102ed3eee42a"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.71.0/calmlens-0.71.0-linux-x64.tar.gz"
      sha256 "a76135ff998508d67cf37d0c7786d787fea214df4258784283acac9fe8d1ba7c"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
