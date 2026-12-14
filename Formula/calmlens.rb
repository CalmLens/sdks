class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.52.1"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.52.1/calmlens-0.52.1-darwin-arm64.tar.gz"
      sha256 "95751f2dae17bb4300a9a88b0bd408e09633021eeb2cb9a78b8f0ac6ef632231"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.52.1/calmlens-0.52.1-darwin-x64.tar.gz"
      sha256 "48195fe7eabb4cfbb8f869f4126ce0561bb9ebaacabde3f237f18a2d69a024ef"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.52.1/calmlens-0.52.1-linux-arm64.tar.gz"
      sha256 "388601348d201874f4505f89a2584320993ef5be663c863eaaa9fd13d971571a"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.52.1/calmlens-0.52.1-linux-x64.tar.gz"
      sha256 "e261f61a418363623988899e2fbf23ab3806998253bed03064436da5bf771c0d"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
