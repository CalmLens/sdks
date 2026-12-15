class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.55.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.55.0/calmlens-0.55.0-darwin-arm64.tar.gz"
      sha256 "a2c375ea5e2acdb43cfefe0764653262fdd8d29bd1770d43d380a4e3a623f728"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.55.0/calmlens-0.55.0-darwin-x64.tar.gz"
      sha256 "ded486558221df6e94c1e0033d647215b2eca9c1773351fe91ce1913874d53c8"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.55.0/calmlens-0.55.0-linux-arm64.tar.gz"
      sha256 "00d85ea7742c30a269a619d09e13817eac571f0bab5aa667490f45e6931ed0d1"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.55.0/calmlens-0.55.0-linux-x64.tar.gz"
      sha256 "fccebbca86bd3564ca22ce04c186c592d222788b1a66f43bdbba663648cee3de"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
