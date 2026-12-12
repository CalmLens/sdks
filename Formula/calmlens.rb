class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.49.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.49.0/calmlens-0.49.0-darwin-arm64.tar.gz"
      sha256 "11655c7d096bbce1eee25c6a7a6b1f312ef8a99477906550b15a0c3292f7f88a"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.49.0/calmlens-0.49.0-darwin-x64.tar.gz"
      sha256 "6ba7be10795d571a36775e942a6ea014c01ee34e8c00cd12d48ac245d5c011d6"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.49.0/calmlens-0.49.0-linux-arm64.tar.gz"
      sha256 "a0030b0eb8b97c80ee148c5ebc86e604d9c18882e852e93991521894b6d3f6da"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.49.0/calmlens-0.49.0-linux-x64.tar.gz"
      sha256 "f9b478c53610861b5f66775c3a449809bf85741462733d9ebed77579155fd752"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
