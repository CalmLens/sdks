class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.52.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.52.0/calmlens-0.52.0-darwin-arm64.tar.gz"
      sha256 "35a0903e55a04082784dddc5be915d77ed80b22ce89ea66568cb3901a49ba787"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.52.0/calmlens-0.52.0-darwin-x64.tar.gz"
      sha256 "0562fb283498f0f5242d4c9309bb3a262bff5ec0332931783809605b69001bfe"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.52.0/calmlens-0.52.0-linux-arm64.tar.gz"
      sha256 "edb5f4e222fba6b0fca523c6dd38bc582086109ced248ba37f3c8544a98e1ef7"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.52.0/calmlens-0.52.0-linux-x64.tar.gz"
      sha256 "04a3e2195a03f2d8a31877e3640e40cb1e0cf986a0c84e9b164d0cfd29931f05"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
