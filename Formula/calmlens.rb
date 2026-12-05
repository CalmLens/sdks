class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.46.0"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.46.0/calmlens-0.46.0-darwin-arm64.tar.gz"
      sha256 "d4b28adfa367c9c7f9c1f4be7c576c594f74ffda8b612629ec3eeb68a9442558"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.46.0/calmlens-0.46.0-darwin-x64.tar.gz"
      sha256 "e854ab1e0aff094d428a5b07b531af3b18bc7e498b014f0bc8e2bb3b999f1c2e"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.46.0/calmlens-0.46.0-linux-arm64.tar.gz"
      sha256 "88363d56a9f93e2d617e34841496289e92ff2e1c5ef9179f7ef4f9ffa114e87d"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.46.0/calmlens-0.46.0-linux-x64.tar.gz"
      sha256 "247cc30aacf7b7965daf39ed389ac35d00d897a66aa6bec2ca2fa2dfaa250dca"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
