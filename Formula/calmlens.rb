class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.79.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.1/calmlens-0.79.1-darwin-arm64.tar.gz"
      sha256 "666ba6d4bf1a90ea67ce49f0bc77b546697a6b78b83c9a2039abe76a019d5f51"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.1/calmlens-0.79.1-darwin-x64.tar.gz"
      sha256 "8efb6a3d1d1a75d6e73cfde05e3612a7eb114d4b217d5e694b20326c4c5df857"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.1/calmlens-0.79.1-linux-arm64.tar.gz"
      sha256 "ab766159dbbf2a0d75bba7701db2a5b3530a4cbcc0724c01d4673720f6cbf693"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.79.1/calmlens-0.79.1-linux-x64.tar.gz"
      sha256 "51e8deed89512ad44fa2cbf915c069c5666a2359d497ba4e1ee3976eb0733fc8"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
