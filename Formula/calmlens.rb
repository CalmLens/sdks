class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.58.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.58.0/calmlens-0.58.0-darwin-arm64.tar.gz"
      sha256 "2148b649f27d6b44e2df371d67d28d5bc9ffdf43999530e1116887727965cc23"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.58.0/calmlens-0.58.0-darwin-x64.tar.gz"
      sha256 "fc3ed4b2339631f7df3ddef39fe5f8c369e0b27c009c3581396482f2373941c9"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.58.0/calmlens-0.58.0-linux-arm64.tar.gz"
      sha256 "6ee2d7bd6383f73036ee1fd21df6a9841aecb3f51e54f42d2b71fcba1a58ad4e"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.58.0/calmlens-0.58.0-linux-x64.tar.gz"
      sha256 "a5b27e298f2ca812ce71e1ea570768941c9cfe47edfdb4c13048a13af0c05e9b"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
