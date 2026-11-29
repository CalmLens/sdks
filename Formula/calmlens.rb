class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.29.2"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.2/calmlens-0.29.2-darwin-arm64.tar.gz"
      sha256 "5cf557de7a99ca1c1a6636d371607327289ac292ac2f68e0cd9b7ef59cac6bd6"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.2/calmlens-0.29.2-darwin-x64.tar.gz"
      sha256 "de1e0959fd8ea8af318906fdb47f7c230586583dccf1f5758dd3807d6b420791"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.2/calmlens-0.29.2-linux-arm64.tar.gz"
      sha256 "259758cfc176ba503d759151b7e980558986e89ebbf5e2d6834aa3a14540f2bf"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.2/calmlens-0.29.2-linux-x64.tar.gz"
      sha256 "5dc0e52454f10096394467e084b22b461d3e092c070a4926d3f6f35261c3d07e"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
