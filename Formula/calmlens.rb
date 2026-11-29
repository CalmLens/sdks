class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.29.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.1/calmlens-0.29.1-darwin-arm64.tar.gz"
      sha256 "4af5dd2425a227d492f16f7f7990cc1cc9788927aea0b8d7877ca678216d92be"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.1/calmlens-0.29.1-darwin-x64.tar.gz"
      sha256 "b1e62b5bb48f1ca4ed8ba25f322a0940c6cbc8ec1096235794e4f3f0aebc7c6e"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.1/calmlens-0.29.1-linux-arm64.tar.gz"
      sha256 "5cbc567c53ac8974595cfbe1b962719ae7890437111cc37eeb2cc2d630474c15"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.29.1/calmlens-0.29.1-linux-x64.tar.gz"
      sha256 "b3cb8c8740658a19a60b1db057fd94e8a95cc33731974a5bc31cd7447f427e20"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
