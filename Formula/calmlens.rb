class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.62.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.62.0/calmlens-0.62.0-darwin-arm64.tar.gz"
      sha256 "a4897e199091e2bc9b89a631f89f4ca0a1a4ae1c7b14e313494e9a49d37c7fee"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.62.0/calmlens-0.62.0-darwin-x64.tar.gz"
      sha256 "b7db24826b92695f33c76faeb013e9a0e1cc5e33709f4f002adbacdf3a27768d"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.62.0/calmlens-0.62.0-linux-arm64.tar.gz"
      sha256 "b39d1f6049df716ebfc85c6f0b4c072f3edce29b0699d0db959e75f84a0ada39"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.62.0/calmlens-0.62.0-linux-x64.tar.gz"
      sha256 "8bcddb2ab7783bf92ce7dae8fdc8bda7d4ee48de3929be43ed2171f46f48c92a"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
