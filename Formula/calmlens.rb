class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.37.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.37.0/calmlens-0.37.0-darwin-arm64.tar.gz"
      sha256 "fe7db128bf3695e2e360a3425d3d09f2c7a6ab5429cecae44dbf7fe7dab89864"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.37.0/calmlens-0.37.0-darwin-x64.tar.gz"
      sha256 "31fcc86e37c081b52aae65938d5c4f460dab943fb845375373834070f408ab5e"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.37.0/calmlens-0.37.0-linux-arm64.tar.gz"
      sha256 "f35e5662fdc680480c2674ff4efdaffdb65c2bea9c4ee7e4866dc3c1ce587bb9"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.37.0/calmlens-0.37.0-linux-x64.tar.gz"
      sha256 "d02a3fb9759e6d22f65d0bf1bbe47f28358ec2667ce38a1ed7e9dbf5eb51554e"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
