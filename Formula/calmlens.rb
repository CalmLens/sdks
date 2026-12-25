class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.69.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.69.0/calmlens-0.69.0-darwin-arm64.tar.gz"
      sha256 "83d070dd81a4204af10dfbb4743a46960a35b69f7e2827c740b9482b5a8b9481"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.69.0/calmlens-0.69.0-darwin-x64.tar.gz"
      sha256 "0b360d1d60e918c68179a72de5e5e99732237f1221c5738edb534a2bdec1e659"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.69.0/calmlens-0.69.0-linux-arm64.tar.gz"
      sha256 "ff3564e1ebb54068e5c039d9ae615a8fb0e57fb5f3867cb74973a628dc056a64"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.69.0/calmlens-0.69.0-linux-x64.tar.gz"
      sha256 "8e793537997c139fd1bdde3458b3bbed42757ff8f8a3bb59057deb5740c6a4e2"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
