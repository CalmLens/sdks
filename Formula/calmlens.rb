class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.74.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.74.0/calmlens-0.74.0-darwin-arm64.tar.gz"
      sha256 "aeb7d633f5a5bbec03adf6a6d32dfbf060daea72a805fec8cb2f041e07087df8"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.74.0/calmlens-0.74.0-darwin-x64.tar.gz"
      sha256 "bda54c5f846ad298e6e8628dc0acef3fd980a8909586ee84557dcb797b6d18fb"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.74.0/calmlens-0.74.0-linux-arm64.tar.gz"
      sha256 "8f616d94a081fc8804b64a5160986997e7df931acd13c569cd523673e249844e"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.74.0/calmlens-0.74.0-linux-x64.tar.gz"
      sha256 "41cd0b945992b237b9470190dd55c0498082447bee72b4e56ca0c84c1ae99af6"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
