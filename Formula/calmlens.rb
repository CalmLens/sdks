class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.75.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.75.0/calmlens-0.75.0-darwin-arm64.tar.gz"
      sha256 "cfc82095a246264592df05e5e747597e62ff4ef8fdafa182a9c1bd9834b894d7"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.75.0/calmlens-0.75.0-darwin-x64.tar.gz"
      sha256 "613ea31bb6b1606c04750168cc6613deb393ab881e64f4914c4f6bfff2fa3bcf"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.75.0/calmlens-0.75.0-linux-arm64.tar.gz"
      sha256 "c6083d55a1641854f65c2915b656e79556da8d58c2c23867fb4e89bf6a40e814"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.75.0/calmlens-0.75.0-linux-x64.tar.gz"
      sha256 "f2650bafaa718bdae16c9ddb9599db88f1838b47e174468a97a700c7cf3ae9db"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
