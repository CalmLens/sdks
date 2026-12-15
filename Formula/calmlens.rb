class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.57.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.57.0/calmlens-0.57.0-darwin-arm64.tar.gz"
      sha256 "1f2e99461c48f8c80b19c23c6de334916133af6c9c32090efc94fa44a9beebd2"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.57.0/calmlens-0.57.0-darwin-x64.tar.gz"
      sha256 "58c2675ceeaea53235f0ac9fd801f7a949d8c42c48da5a1a342576c423671f4e"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.57.0/calmlens-0.57.0-linux-arm64.tar.gz"
      sha256 "50c4c1a44e5feeff91b40dadc81c1614dd7f1f60e09b1b519302284d7f4e58fe"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.57.0/calmlens-0.57.0-linux-x64.tar.gz"
      sha256 "9018d3027b29069fcd89375b208cd05930d251058985f2f3b1772607014723d9"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
