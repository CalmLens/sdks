class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.36.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.36.0/calmlens-0.36.0-darwin-arm64.tar.gz"
      sha256 "c53235f9d595b487ef89c19fddf0c7c5a8f486ae8eb810c728ff5cc56050307c"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.36.0/calmlens-0.36.0-darwin-x64.tar.gz"
      sha256 "eba307c6171f342bda1103194696b05a32aa8ef881b95c6f5edb9a91f4c9b23f"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.36.0/calmlens-0.36.0-linux-arm64.tar.gz"
      sha256 "f2832f53628830ba3b43f4d45c6041dc058c2277458691a484715ecb60f69717"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.36.0/calmlens-0.36.0-linux-x64.tar.gz"
      sha256 "5766c525491e2d4d7aa1aa855048f60b05f40b5eeb7a7fa48cacfc50b43b2d2f"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
