class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.44.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.44.0/calmlens-0.44.0-darwin-arm64.tar.gz"
      sha256 "9a10acfb1079d6fd784b0b5217b3851d5daab459c0800b9a92958fdddf28c8f9"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.44.0/calmlens-0.44.0-darwin-x64.tar.gz"
      sha256 "d426a60fa3c0f6a67e32c962891a1eb479433a6274ec5066618ccf29db6ad7f7"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.44.0/calmlens-0.44.0-linux-arm64.tar.gz"
      sha256 "f83938f59dc4537c0a3ff5d3188f7ebe28859f14ea594256e6b5a1d25da5968d"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.44.0/calmlens-0.44.0-linux-x64.tar.gz"
      sha256 "b3a16d996ef29226f56a22c45ef0d8664673374942e060604b6ff55b087afffc"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
