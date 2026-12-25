class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.64.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.64.0/calmlens-0.64.0-darwin-arm64.tar.gz"
      sha256 "02c729c934ee8c268a4b5a6c0e2191b215269dd455456c5232b168c63713036a"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.64.0/calmlens-0.64.0-darwin-x64.tar.gz"
      sha256 "eb9008e566267d661b1ea7d634ec35172ba47fc71c52ab69dcbeed3fcaffa86b"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.64.0/calmlens-0.64.0-linux-arm64.tar.gz"
      sha256 "0bcf70806616a1a087e070ce1f47349fd2b6842ac873f9d4c361419f1a62fabf"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.64.0/calmlens-0.64.0-linux-x64.tar.gz"
      sha256 "815f3271a5f76e19070ba14726a1d2202e6b9e6a716e9b1541dcbf9495f3c919"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
