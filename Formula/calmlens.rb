class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.68.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.68.0/calmlens-0.68.0-darwin-arm64.tar.gz"
      sha256 "138ea28a42757c9816f5a929ebfd2d5ebe3df4093d60013714fdc97eebfca855"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.68.0/calmlens-0.68.0-darwin-x64.tar.gz"
      sha256 "3f41abe567abb10d549a383e3f72c73897b9bcc26969caa52d54f48aed4e72a1"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.68.0/calmlens-0.68.0-linux-arm64.tar.gz"
      sha256 "6761b23e722092b732c0d0b0d77c63d4d3ef15c6508c253132f0cb99c9e27040"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.68.0/calmlens-0.68.0-linux-x64.tar.gz"
      sha256 "c364c132ffeb9b43c5d2c65552abae142c319ce59e65bd4a3af6ab86411abc5a"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
