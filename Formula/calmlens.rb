class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.35.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.35.0/calmlens-0.35.0-darwin-arm64.tar.gz"
      sha256 "e23876bdff08c6013b8119c000746222e0254b63c2865dcb7f6ab7ac9ce22be7"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.35.0/calmlens-0.35.0-darwin-x64.tar.gz"
      sha256 "ea2b023c43c293b772c6064714f5e3574d87afbbd711139d0dfd83f226bf1223"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.35.0/calmlens-0.35.0-linux-arm64.tar.gz"
      sha256 "8030e882bb66879c25e075127aa6675f63b02e97e922edd76e919d2e5cea5275"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.35.0/calmlens-0.35.0-linux-x64.tar.gz"
      sha256 "260dd9cac224e8ff1803bdd62dcb9b4bf9b69cb0ad87c57aa9ce49b1ee1c0c3d"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
