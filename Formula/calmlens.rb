class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.48.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.0/calmlens-0.48.0-darwin-arm64.tar.gz"
      sha256 "f303927668e6e876a62a1014f9e4b16077efe12e3efcec0bcd4182bc58d5b9a6"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.0/calmlens-0.48.0-darwin-x64.tar.gz"
      sha256 "aefbe04cb662ae7f7207ada2b63bf1b1a00d1240f6de81226d0a11c8b64a44b9"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.0/calmlens-0.48.0-linux-arm64.tar.gz"
      sha256 "bbda9f35ceb67b80593d0b86c46638fd82cff411cd8ca72604250b9dc6bca829"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.48.0/calmlens-0.48.0-linux-x64.tar.gz"
      sha256 "2552e1e45e917a91b12dfc5e0df64b6a69540724805129ba89b26319e52771e3"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
