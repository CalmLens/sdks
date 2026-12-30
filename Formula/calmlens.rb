class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.80.2"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.2/calmlens-0.80.2-darwin-arm64.tar.gz"
      sha256 "dd3702d8598cb1eb21843c63487b30a8f75a7b088c20d2dcf94dcd8c591d3ec7"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.2/calmlens-0.80.2-darwin-x64.tar.gz"
      sha256 "89ed790a7843c5474820b632b8a1dd9a7e44a89db8bee21a1f46eb97bc733217"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.2/calmlens-0.80.2-linux-arm64.tar.gz"
      sha256 "3a3df6b2f746eaebd720256f9d26cbefd90a54d8889fde57fe9504d0c50a58cf"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.80.2/calmlens-0.80.2-linux-x64.tar.gz"
      sha256 "bd245c12126c7f4dd89681fd51c991fa1a4ca1a4ae16562b60eddd4d730b6568"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
