class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.32.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.32.0/calmlens-0.32.0-darwin-arm64.tar.gz"
      sha256 "e4dce54d86f8f2e51706e0959e3df586b7d74e9a62692a2316b3bce3088cbfcb"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.32.0/calmlens-0.32.0-darwin-x64.tar.gz"
      sha256 "bfa47b246cdefff3dccb03abc9246ac7241dc1a15a7d7efba1b7b0d7d10a8ec5"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.32.0/calmlens-0.32.0-linux-arm64.tar.gz"
      sha256 "d876bba7bc9051b0cc94c25f831470dc28bdcccfee3849267feffc2e628bd902"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.32.0/calmlens-0.32.0-linux-x64.tar.gz"
      sha256 "696563580726a5eb62e8413cb1dce61f9dfa72f1f0971bd8d54af06e2d33b264"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
