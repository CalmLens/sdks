class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.37.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.37.1/calmlens-0.37.1-darwin-arm64.tar.gz"
      sha256 "4c1ab5721e6c142ba90b83784f9981693218d6c54bd4fa76b831e60d59b00ffb"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.37.1/calmlens-0.37.1-darwin-x64.tar.gz"
      sha256 "f70cf9cf3e3f005b2480d2a7380c787b3fcba4c602d63a70c652afe6249af36a"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.37.1/calmlens-0.37.1-linux-arm64.tar.gz"
      sha256 "dbce45bf1ae6a113797d25d78d02b4cee3063b19b50e2cf17e34757a7db75c6a"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.37.1/calmlens-0.37.1-linux-x64.tar.gz"
      sha256 "57bb5a685359dd47484919f690469ab89b0467dddefa493c08739cda2b718394"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
