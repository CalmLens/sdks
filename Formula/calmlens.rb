class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.61.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.61.1/calmlens-0.61.1-darwin-arm64.tar.gz"
      sha256 "3f9b23e669bba3c25dc208bcb70ec581440971069f279d5b89063bef3b554119"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.61.1/calmlens-0.61.1-darwin-x64.tar.gz"
      sha256 "ef46683361beed5d8c1442efc3aea26d26e56cf321c73aa5c64a53ef4ea46e4a"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.61.1/calmlens-0.61.1-linux-arm64.tar.gz"
      sha256 "a9dd0de13296b7f8fc0b3cb3b367c4237ba588e729df2916b095217f311e1c3c"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.61.1/calmlens-0.61.1-linux-x64.tar.gz"
      sha256 "7f97bc3f1adfb06fc980afea9366fc0a4d1f39edc18e0f5dbb23ec151061b8c9"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
