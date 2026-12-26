class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.73.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.73.0/calmlens-0.73.0-darwin-arm64.tar.gz"
      sha256 "946a4dcb922194ddd9cb916e748d8be5e75f459752065c5b63e46abd74143a93"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.73.0/calmlens-0.73.0-darwin-x64.tar.gz"
      sha256 "5ee87f3f8a15310408f19a21bf8ec5a36665de89e247b7f21240d57c48d3f2a1"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.73.0/calmlens-0.73.0-linux-arm64.tar.gz"
      sha256 "8bf3d20ffce5785e996b61ec91ecdc4bbc1d881f90f7f6d85daf8a5a97647922"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.73.0/calmlens-0.73.0-linux-x64.tar.gz"
      sha256 "9b67d450a26d18607cb69cdab8910206532691e44396ccc360ad5bc87583a2a3"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
