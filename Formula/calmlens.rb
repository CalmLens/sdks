class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.59.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.59.0/calmlens-0.59.0-darwin-arm64.tar.gz"
      sha256 "bece1d027b9ab31ac7029409eade326d0827a061d1fe4fe0771902600c723c31"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.59.0/calmlens-0.59.0-darwin-x64.tar.gz"
      sha256 "1595cabc0f145929765d1e2442140f25374894f4365a4a7f760fdfc5151a569a"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.59.0/calmlens-0.59.0-linux-arm64.tar.gz"
      sha256 "1f9ce6ae777c6cc073576804a8a6ace89107bde46ca330656b5b12c36f7023d9"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.59.0/calmlens-0.59.0-linux-x64.tar.gz"
      sha256 "54bdbe9af9024323dd11adc01c2cf75ea918ba9cf09d309a6d56f1015a72534d"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
