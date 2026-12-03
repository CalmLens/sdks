class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.40.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.40.0/calmlens-0.40.0-darwin-arm64.tar.gz"
      sha256 "fe0e97a42781d3f0406d73faea6a19bb105fcca05160aa3d112d958a8e368412"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.40.0/calmlens-0.40.0-darwin-x64.tar.gz"
      sha256 "e2b6af8c9c50c21c3ddfc5de03f47280650f1b99bcd94092cb9f26a2c64ad993"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.40.0/calmlens-0.40.0-linux-arm64.tar.gz"
      sha256 "3faf2c682b6c94f7ca962bd9cae2db6e5bc6e349a319f6dc1b9350047a617596"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.40.0/calmlens-0.40.0-linux-x64.tar.gz"
      sha256 "d923da64f22c3ddaea3f613bd78a3bb037ac60e62f85e91cfd9a73fe554b5477"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
