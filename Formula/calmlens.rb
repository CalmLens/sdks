class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.53.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.0/calmlens-0.53.0-darwin-arm64.tar.gz"
      sha256 "e7772fdaec23b5677556ef7cadf49aa94d198bcae7ea205f98740ee2eac60ab6"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.0/calmlens-0.53.0-darwin-x64.tar.gz"
      sha256 "9fd7528fa59742c289f8388066405714f21d3326cf86af99a2acf6ea1034f8b6"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.0/calmlens-0.53.0-linux-arm64.tar.gz"
      sha256 "f87e01816ec15a0612ea9bd2d2de711b93c8e7e7c23356ac8c1b636e0d0414a8"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.53.0/calmlens-0.53.0-linux-x64.tar.gz"
      sha256 "bff2cd38b052b9d7d323899abf6d0487967ea49f30f785adac7c6b81c31e74f1"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
