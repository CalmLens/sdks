class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.60.2"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.2/calmlens-0.60.2-darwin-arm64.tar.gz"
      sha256 "9cbb21d90c896fd87cc17de43f8353a02b63ff00909a9d69550a077a1078cebc"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.2/calmlens-0.60.2-darwin-x64.tar.gz"
      sha256 "74e7fb8011a8c0e6bffb19852d72d3f4620cae2e9957e0dd2533f37d3b11e4d4"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.2/calmlens-0.60.2-linux-arm64.tar.gz"
      sha256 "aacc02d09832b1ad3d3eb471773812475481fbe6f6c26837b73e0340eba666f5"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.60.2/calmlens-0.60.2-linux-x64.tar.gz"
      sha256 "3a84c8e55893eec5bec014a0e020433d01c0e0b9c192615a906f0b7505578db6"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
