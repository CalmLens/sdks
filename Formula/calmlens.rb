class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.29.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.0/calmlens-0.29.0-darwin-arm64.tar.gz"
      sha256 "17a9f2c789daa39bb16d0318ad00d7548c0a7c6d447e97874ccea86d0ded8168"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.0/calmlens-0.29.0-darwin-x64.tar.gz"
      sha256 "25d765cbeeadd62a8d10479fd771e3f75a65ca464dedda31c0d2625f58a157cb"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.0/calmlens-0.29.0-linux-arm64.tar.gz"
      sha256 "a4666dde00a725a4b96ad132368d2f40209c74bcc97c19008090ac521582fabd"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.0/calmlens-0.29.0-linux-x64.tar.gz"
      sha256 "af73dea5f9b654b5b64d58782f13524f94502a411c41960a24349b07dca98b36"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
