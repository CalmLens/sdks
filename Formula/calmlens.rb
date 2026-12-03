class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.38.3"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.3/calmlens-0.38.3-darwin-arm64.tar.gz"
      sha256 "9a5da22636cbcb34c992e61983dba8e6e8e70f1ab96f07dc1dbef1c9179d5647"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.3/calmlens-0.38.3-darwin-x64.tar.gz"
      sha256 "f7f9a3055938f370807ae06bff0d68963784a989336507abe8b3ffd8884c57a5"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.3/calmlens-0.38.3-linux-arm64.tar.gz"
      sha256 "1edfb6da903d0fe92c3b72990cb61d0fb540e18e2fb9df4d5786bb2c8f7bcd77"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.3/calmlens-0.38.3-linux-x64.tar.gz"
      sha256 "a47443730e1fe1f1cb8984dadf30327e89facbff69249d9f5a1a011008911347"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
