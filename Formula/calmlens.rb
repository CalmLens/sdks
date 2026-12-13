class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.51.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.51.0/calmlens-0.51.0-darwin-arm64.tar.gz"
      sha256 "34ad05fc871993f900eb1939918461ac0f82a2ca0c184b355fafc22d65e16ca2"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.51.0/calmlens-0.51.0-darwin-x64.tar.gz"
      sha256 "951c120604f8dcb1d8e4569c3fee4ea7296907bcaedcf5fb96cd35576af2c22b"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.51.0/calmlens-0.51.0-linux-arm64.tar.gz"
      sha256 "e1c09f7067e3be8f573fac35e343bd410974e11910b0496207717465c10f0cc8"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.51.0/calmlens-0.51.0-linux-x64.tar.gz"
      sha256 "f5ac5c7ad7bbb49a683f565543fd5866a8b6b6da36f6924ef32a0207837a36b9"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
