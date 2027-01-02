class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.81.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.81.0/calmlens-0.81.0-darwin-arm64.tar.gz"
      sha256 "890bde6ebffa93983b53b845acea1d0284f119bc06d00c96b4e0a3203218a0c5"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.81.0/calmlens-0.81.0-darwin-x64.tar.gz"
      sha256 "f03c9636dcb875b8bd342d6a932b152230ba48a390ae2667721ee05f2269f7cf"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.81.0/calmlens-0.81.0-linux-arm64.tar.gz"
      sha256 "ba47bd138ec39a68c69dbed9e36139d769911d8f9f215e74379858b09c006e53"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.81.0/calmlens-0.81.0-linux-x64.tar.gz"
      sha256 "5df456ae16e1c77667fa5dcd53320c18707b14c1d6ac3c19941a6bc61fdd5596"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
