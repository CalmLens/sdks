class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.38.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.0/calmlens-0.38.0-darwin-arm64.tar.gz"
      sha256 "e67dfbeb5e4d18827eb3e29cac869a1734b406cd37afa8d9426f49a1b03777e4"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.0/calmlens-0.38.0-darwin-x64.tar.gz"
      sha256 "79c1ced7c84d5bb4a0203a17bdaa842b8833345ed5dc19526cfab946e05d118c"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.0/calmlens-0.38.0-linux-arm64.tar.gz"
      sha256 "a40ac1cba17500cecba30206abc02d52b328e44f2ff7e26b3315c0c137d1b8fb"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.38.0/calmlens-0.38.0-linux-x64.tar.gz"
      sha256 "ffeaedb4da303a2f7e90fb0871339d761f0c5e2fdc1b8e402e41b19eb65049f4"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
