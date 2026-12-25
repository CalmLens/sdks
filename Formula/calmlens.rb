class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.66.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.66.0/calmlens-0.66.0-darwin-arm64.tar.gz"
      sha256 "ed75460305a711d4b51c6d19cae456fbad8fb329d88ed2dbb047e420ac8f257c"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.66.0/calmlens-0.66.0-darwin-x64.tar.gz"
      sha256 "df2c7c0e8f376cf0ab5f0d2f9b509c03e751adf444cc38e341f2a9ae18f41524"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.66.0/calmlens-0.66.0-linux-arm64.tar.gz"
      sha256 "7398eaeca88b066b7a5bfd45f2732cff0fe62a6350a56d7a7a51134da4f4626e"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.66.0/calmlens-0.66.0-linux-x64.tar.gz"
      sha256 "710cff0425fc2c9ccf886e76a08fe2a63dce411522e7defae8b711fe248f8b8c"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
