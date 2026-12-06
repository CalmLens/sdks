class Calmlens < Formula
  desc "CalmLens CLI for local webhook development"
  homepage "https://calmlens.com"
  version "0.47.2"

  on_macos do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.2/calmlens-0.47.2-darwin-arm64.tar.gz"
      sha256 "e8bd098136e1bedcf07b682e1d2931b8431b28245872038b449b2f55db8832f7"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.2/calmlens-0.47.2-darwin-x64.tar.gz"
      sha256 "82ced3ac94271fa03c1a5078ebbcff22f127f7918b303e870fc4af9644ee951a"
    end
  end
  on_linux do
    on_arm do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.2/calmlens-0.47.2-linux-arm64.tar.gz"
      sha256 "a0ac462990aae6d9021e7ec20179422a82fd8c6981ee2b3b4e48578935ce23a0"
    end
    on_intel do
      url "https://github.com/CalmLens/sdks/releases/download/cli-v0.47.2/calmlens-0.47.2-linux-x64.tar.gz"
      sha256 "f61334174617c63860a2c9ebb21f9e5ba2907eba4d7d39198cc902ddcc2cf1d6"
    end
  end

  def install
    bin.install "calmlens"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/calmlens --version").strip
  end
end
