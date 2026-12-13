class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.50.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.50.0/calmlens-0.50.0-darwin-arm64.tar.gz"
      sha256 "d3806bff2cef181f471906c1eb7d92ebbb1c487ec938dd5a4452f019e772bf84"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.50.0/calmlens-0.50.0-darwin-x64.tar.gz"
      sha256 "c916f1b6f1547427d54727770a5a2f186697edb8a06c549f664243b420b3ad7e"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.50.0/calmlens-0.50.0-linux-arm64.tar.gz"
      sha256 "8547c21590383865cf84d3c0e0c5bfafaabf752269cd11d3c3aaaca638a28902"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.50.0/calmlens-0.50.0-linux-x64.tar.gz"
      sha256 "47cd8e11cdf436bd2fd713d2efba15bec705e218fb3b37fd4113af52ab99ec51"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
