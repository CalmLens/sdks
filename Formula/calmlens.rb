class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.47.5"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.5/calmlens-0.47.5-darwin-arm64.tar.gz"
      sha256 "a78108bf92b097c0b4da8c386f4d21dd9b5dfec1adca8da10bef93e2ac854e95"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.5/calmlens-0.47.5-darwin-x64.tar.gz"
      sha256 "a481f55bb7d762c45721c82b267d37aceca09fefd2111d28f0a29a78fec95012"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.5/calmlens-0.47.5-linux-arm64.tar.gz"
      sha256 "3a0816d88e71a9d6932aa987b7b25e27ea25a21de1114e6f3054e9ca1981d08c"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.5/calmlens-0.47.5-linux-x64.tar.gz"
      sha256 "6141c7755e5f27be415b1f2834e319790e1e403b252ca07d4e4bcda44f3fa755"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
