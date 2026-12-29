class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.78.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.78.0/calmlens-0.78.0-darwin-arm64.tar.gz"
      sha256 "303d9c667b6ff3d896768bbbba2af1a43e64e380dab01b7e3ef0e8adf561b912"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.78.0/calmlens-0.78.0-darwin-x64.tar.gz"
      sha256 "7c1f5c5b06823b71bcabf7e94c4203329e396cd44857c0379e112be91749e313"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.78.0/calmlens-0.78.0-linux-arm64.tar.gz"
      sha256 "2b0a5bf4943724b6e83346edf4dab633bf80e4bdde0c66dc6d526c95930b5b14"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.78.0/calmlens-0.78.0-linux-x64.tar.gz"
      sha256 "215d81f996848037dbbcaabd06bb83fc79da6a6087acc01d25b10d386879bcf3"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
