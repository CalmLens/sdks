class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.77.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.77.0/calmlens-0.77.0-darwin-arm64.tar.gz"
      sha256 "556c42cb9bb498f485334485c250fa6374fca90e1e5aba2fae706887d06b4ea8"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.77.0/calmlens-0.77.0-darwin-x64.tar.gz"
      sha256 "1fc43ea10bf17cb4056862514fe1da737eee67fa165b0eb4f6395504aa2f1740"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.77.0/calmlens-0.77.0-linux-arm64.tar.gz"
      sha256 "81da9733652692d6e4d74ce6e4b15f815524958374744d69c81e637d145e5845"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.77.0/calmlens-0.77.0-linux-x64.tar.gz"
      sha256 "ddf8339802b1c7718341f6b736dc2f3792f669fe1d59cf4e8510cf1e5ecd1c95"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
