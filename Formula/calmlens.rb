class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.67.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.67.0/calmlens-0.67.0-darwin-arm64.tar.gz"
      sha256 "f9fa124a401fab7b2ee63b1ebfe41282cd7fcf14a01f0efd9ada8108e5d90f1e"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.67.0/calmlens-0.67.0-darwin-x64.tar.gz"
      sha256 "185c7440f891440d2cebfb5f00483b854f49166367118c14bb859e9337392999"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.67.0/calmlens-0.67.0-linux-arm64.tar.gz"
      sha256 "27b7970ae5c4a6e2a7d1b7d5d8c828574b3c94d9f428489712d504be9edd0434"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.67.0/calmlens-0.67.0-linux-x64.tar.gz"
      sha256 "d5d699b550c66909a0a82e0cee74fc3d5c53d626e44c19d44f8d1bdcd5797377"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
