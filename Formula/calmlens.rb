class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.47.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.1/calmlens-0.47.1-darwin-arm64.tar.gz"
      sha256 "8596244903672b64cb8ef5907d6b3c8bb06382bcb63c21dad8dd18a1a0917505"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.1/calmlens-0.47.1-darwin-x64.tar.gz"
      sha256 "82abfd9304f8d072e1526f7c00808aa6e5de546f6f98630f04c9f16e70044a4c"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.1/calmlens-0.47.1-linux-arm64.tar.gz"
      sha256 "9cc79beacc5d442cf0a0c6ebfc993d82530bffbb30931eb147b242e679321808"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.1/calmlens-0.47.1-linux-x64.tar.gz"
      sha256 "fdae2429556c5c1202020f29f3b6b6067f2876d69f0ce116e044baacb7768d23"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
