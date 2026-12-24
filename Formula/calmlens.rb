class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.63.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.63.0/calmlens-0.63.0-darwin-arm64.tar.gz"
      sha256 "c617488596e4f322ead7171b8eff8d46f45f24537e6c9d82a358de41f7ef4413"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.63.0/calmlens-0.63.0-darwin-x64.tar.gz"
      sha256 "c7b5d416ab77a6afcd89b5ac09c5f04ee8944069dbce1a6d686922f1ee9e8160"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.63.0/calmlens-0.63.0-linux-arm64.tar.gz"
      sha256 "6dbbcfde6724f264c94e4b63404b74e2f15303377a1c4427ca0c4e4593df995c"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.63.0/calmlens-0.63.0-linux-x64.tar.gz"
      sha256 "b051ac5db3ef36a4d0c51b311e8a4d2ac61fed237dcf34e2ce438ad46c663a0a"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
