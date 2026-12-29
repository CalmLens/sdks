class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.79.2"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.2/calmlens-0.79.2-darwin-arm64.tar.gz"
      sha256 "15ca6cefdfb83721c395a6d186406a75232fe1bcb73587581fd1a64ce0229e3c"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.2/calmlens-0.79.2-darwin-x64.tar.gz"
      sha256 "5f7779d8263f6da9abe9ea8bed6ebabf109168164d5230dd80b68dc168dc55e2"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.2/calmlens-0.79.2-linux-arm64.tar.gz"
      sha256 "ae1200b7f65d046667e025a328e81c776e9dfe2d254607090f71655a9dc793c9"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.2/calmlens-0.79.2-linux-x64.tar.gz"
      sha256 "72281059b226680e5d609dda7ed9bda7fcc7da913b6159b9bc9118fdf61749b5"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
