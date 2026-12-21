class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.62.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.62.1/calmlens-0.62.1-darwin-arm64.tar.gz"
      sha256 "1cdd0314e08e749001a75f4e87e438c25e0a722942a7a1414fdd140f25dad010"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.62.1/calmlens-0.62.1-darwin-x64.tar.gz"
      sha256 "fbc6ff6494e36056715a6ee478a1c2c6558dd8c8e78399704d5ccef29ee217de"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.62.1/calmlens-0.62.1-linux-arm64.tar.gz"
      sha256 "683d350d88a8953c65d35a8207407246015e033624efb5851ab5fc10348b3a5e"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.62.1/calmlens-0.62.1-linux-x64.tar.gz"
      sha256 "7b5798e496174828934e6f0c992f846cbb1f44ef52cb1703995b33f1c2f75588"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
