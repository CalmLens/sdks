class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.42.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.42.0/calmlens-0.42.0-darwin-arm64.tar.gz"
      sha256 "658b8c0cbb49bcf7bd7259f1d9208c2ee98db9fc0e634551cded67ae4ef814cb"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.42.0/calmlens-0.42.0-darwin-x64.tar.gz"
      sha256 "0c16a1078d088508b74a2ac6a502e51603ebc658beafa318633e7f1a61b0a460"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.42.0/calmlens-0.42.0-linux-arm64.tar.gz"
      sha256 "80203e13c3e182b2a239195244f138fdcdbf87aad84ba18f7a24ba9b70f7aaeb"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.42.0/calmlens-0.42.0-linux-x64.tar.gz"
      sha256 "9c8519cbf7be438f0556d97eda6d9a4907933ba2d9d472c563d361e9b8d7f381"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
