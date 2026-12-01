class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.31.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.31.1/calmlens-0.31.1-darwin-arm64.tar.gz"
      sha256 "adf7ca1edf771be31eec3d16561e8b7bd3be1325cd2f04d87a18296e9bca3ae8"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.31.1/calmlens-0.31.1-darwin-x64.tar.gz"
      sha256 "a368009bdbb5e1049d0bd29596694a00e5e3f6d6c81f97d8a325e1fbb9cb65d8"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.31.1/calmlens-0.31.1-linux-arm64.tar.gz"
      sha256 "671a551eb39ef37cc197dd36a1083c3b37a51f304452ac985440d60eeca2e991"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.31.1/calmlens-0.31.1-linux-x64.tar.gz"
      sha256 "7860ead7090ee66934aa87b9d7676c5d12b7e26a6b68db081b9a31190888a09a"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
